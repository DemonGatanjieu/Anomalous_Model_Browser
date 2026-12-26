"""The scan's renaming of model files and --undo (scraper.py): never over another model or its cover and
notes, never the only copy to the Recycle Bin, and written down after each file."""
import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN)]

import isolated_layout  # noqa: E402, F401 - side files beside the model, whatever this computer chose
import scraper  # noqa: E402

IGNORES_CASE = os.path.exists(__file__.upper())


class ScanRenameTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        self.binned = []

    def make(self, stem, name=None, text=None, **side):
        """<stem>.safetensors, known to Civitai as `name` v1 when given, and its side files."""
        (self.dir / f"{stem}.safetensors").write_text(text or f"model {stem}", encoding="utf-8")
        if name:
            record = {"id": 5, "modelId": 6, "name": "v1", "model": {"name": name}, "images": []}
            (self.dir / f"{stem}.info").write_text(json.dumps(record), encoding="utf-8")
        for suffix, words in side.items():
            (self.dir / f"{stem}.{suffix}").write_text(words, encoding="utf-8")

    def texts(self, *left_out):
        return {path.name: path.read_text(encoding="utf-8") for path in self.dir.iterdir()
                if path.suffix not in left_out and path.name not in (".scan_result.json", "report.jsonl", "backup_rename_log.json")}

    def scan(self, *flags):
        report = self.dir / "report.jsonl"
        argv = ["scraper.py", str(self.dir), "--offline-only", "--skip-media", "--report-file", str(report), *(flags or ("--physical-rename",))]
        with mock.patch.object(sys, "argv", argv), redirect_stdout(io.StringIO()), \
                mock.patch.object(scraper, "move_to_trash", side_effect=lambda *paths: self.binned.extend(map(os.path.basename, paths))):
            scraper.main()
        return {os.path.basename(item["file"]): item for item in map(json.loads, report.read_text(encoding="utf-8").splitlines()) if "file" in item}

    def undo(self):
        with mock.patch.object(sys, "argv", ["scraper.py", str(self.dir), "--undo"]), redirect_stdout(io.StringIO()) as said:
            with self.assertRaises(SystemExit):
                scraper.main()
        return said.getvalue()

    def log(self):
        return {os.path.basename(old): os.path.basename(new) for old, new in json.loads((self.dir / "backup_rename_log.json").read_text(encoding="utf-8")).items()}

    def test_a_model_moves_with_its_side_files_and_comes_back(self):
        self.make("x", "Cat", png="cover")
        before = self.texts(".info")
        self.assertEqual(os.path.basename(self.scan()["x.safetensors"]["renamed_to"]), "Cat_v1.safetensors")
        self.assertEqual(self.texts(".info"), {"Cat_v1.safetensors": "model x", "Cat_v1.png": "cover"})
        self.assertTrue((self.dir / "Cat_v1.info").exists())
        self.undo()
        self.assertEqual(self.texts(".info"), before)

    def test_a_cover_or_notes_under_the_new_name_are_never_written_over(self):
        self.make("x", "Cat", png="cover of x", txt="notes of x")
        (self.dir / "Cat_v1.gguf").write_text("another format", encoding="utf-8")
        (self.dir / "Cat_v1.png").write_text("MY cover", encoding="utf-8")
        before = self.texts(".info")
        entry = self.scan()["x.safetensors"]
        self.assertEqual((entry["status"], entry["error"]), ("failed", "name_conflict"))
        self.assertEqual((self.texts(".info"), self.binned), (before, []))
        self.assertFalse((self.dir / "backup_rename_log.json").exists())

    @unittest.skipUnless(IGNORES_CASE, "a file system where cat and Cat are one file")
    def test_a_name_that_differs_in_case_alone_does_not_bin_the_model(self):
        self.make("cat_v1", "Cat", png="cover")
        self.scan()
        self.assertEqual(self.binned, [])
        self.assertEqual(self.texts(".info"), {"Cat_v1.safetensors": "model cat_v1", "Cat_v1.png": "cover"})

    def test_a_link_to_the_model_is_no_copy_of_it(self):
        self.make("x", "Cat")
        try:
            os.link(self.dir / "x.safetensors", self.dir / "Cat_v1.safetensors")
        except OSError:
            self.skipTest("no hard links here")
        self.assertEqual(self.scan()["x.safetensors"]["error"], "name_conflict")
        self.assertEqual(self.binned, [])

    def test_a_true_copy_goes_without_the_side_files_another_format_uses(self):
        self.make("x", "Cat", text="same", png="cover")
        self.make("Cat_v1", text="same")
        (self.dir / "x.gguf").write_text("another format", encoding="utf-8")
        self.scan()
        self.assertEqual(self.binned, ["x.safetensors"])

    def test_a_scan_that_is_stopped_can_still_be_undone(self):
        self.make("a", "Ant")
        self.make("b", "Bee")
        scan_one = scraper.scan_one

        def stopped(args, state, rename_log, root, filename, previous):
            if filename == "b.safetensors":
                raise KeyboardInterrupt
            return scan_one(args, state, rename_log, root, filename, previous)

        with mock.patch.object(scraper, "scan_one", side_effect=stopped), self.assertRaises(KeyboardInterrupt):
            self.scan()
        self.assertEqual(self.log(), {"a.safetensors": "Ant_v1.safetensors"})
        self.undo()
        self.assertEqual(sorted(self.texts(".info")), ["a.safetensors", "b.safetensors"])

    def test_undo_leaves_a_newer_file_under_the_old_name(self):
        self.make("x", "Cat")
        self.scan()
        self.make("x", text="a NEWER model")
        before = self.texts()
        self.assertIn("没有恢复", self.undo())
        self.assertEqual(self.texts(), before)

    def test_a_file_renamed_twice_comes_all_the_way_back(self):
        self.make("x", "Cat")
        self.scan()
        info = self.dir / "Cat_v1.info"
        info.write_text(info.read_text(encoding="utf-8").replace('"v1"', '"v2"'), encoding="utf-8")
        self.scan()
        self.assertEqual(self.log(), {"x.safetensors": "Cat_v1.safetensors", "Cat_v1.safetensors": "Cat_v2.safetensors"})
        self.undo()
        self.assertEqual(self.texts(".info"), {"x.safetensors": "model x"})

    def test_a_damaged_record_of_renames_is_kept_and_does_not_stop_the_scan(self):
        self.make("x", "Cat")
        (self.dir / "backup_rename_log.json").write_text('{"a": "b"', encoding="utf-8")
        self.scan()
        self.assertEqual(self.log(), {"x.safetensors": "Cat_v1.safetensors"})
        [kept] = self.dir.glob("backup_rename_log.json.unreadable-*.bak")
        self.assertEqual(kept.read_text(encoding="utf-8"), '{"a": "b"')


if __name__ == "__main__":
    unittest.main()
