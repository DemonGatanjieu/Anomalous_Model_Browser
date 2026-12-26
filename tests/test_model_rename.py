"""Renaming a model takes its side files along: all of them or none, and never over another file
(model_sidecars.rename_model), from the model editor (api/model_metadata.py)."""
import asyncio
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

import isolated_layout  # noqa: E402, F401 - side files beside the model, whatever this computer chose
import model_sidecars as sidecars  # noqa: E402
from api import metadata, model_metadata  # noqa: E402

IGNORES_CASE = os.path.exists(__file__.upper())


class Asked(dict):
    def __init__(self, body):
        super().__init__()
        self.body = body

    async def json(self):
        return self.body


class RenameTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        metadata.clear_metadata_cache()

    def make(self, *names):
        for name in names:
            path = self.dir / name
            path.parent.mkdir(exist_ok=True)
            path.write_text(json.dumps({"from": name}) if name.endswith((".json", ".info")) else name, encoding="utf-8")

    def files(self):
        return {path.relative_to(self.dir).as_posix(): path.read_text(encoding="utf-8") for path in self.dir.rglob("*") if path.is_file()}

    def rename(self, filename, name, **more):
        with mock.patch.object(model_metadata, "resolve_folder_subdir", return_value=(str(self.dir), str(self.dir))):
            return json.loads(asyncio.run(model_metadata.api_update_metadata(Asked(
                {"type": "loras", "filename": filename, "custom_name": name, "physical_rename": True, **more}))).text)

    def test_the_model_its_cover_and_its_notes_move_together(self):
        self.make("cat.safetensors", "cat.info", "cat.preview.png", ".amb/cat.anomalous.json")
        self.assertEqual(self.rename("cat.safetensors", "dog", custom_notes="mine")["new_filename"], "dog.safetensors")
        files = self.files()
        self.assertEqual(sorted(files), [".amb/dog.anomalous.json", "dog.info", "dog.preview.png", "dog.safetensors"])
        notes = json.loads(files[".amb/dog.anomalous.json"])
        self.assertEqual((notes["custom_name"], notes["custom_notes"], notes["from"]), ("dog", "mine", ".amb/cat.anomalous.json"))

    def test_a_name_in_use_changes_nothing_and_says_by_what(self):
        for taken in ("dog.safetensors", "dog.gguf", "dog.preview.png", "dog.anomalous.json", ".amb/dog.info"):
            with self.subTest(taken):
                self.make("cat.safetensors", "cat.preview.png", "cat.anomalous.json", taken)
                before = self.files()
                answer = self.rename("cat.safetensors", "dog", custom_notes="new words", reset_cover=True)
                self.assertEqual((answer["status"], answer["code"], answer["file"]), ("error", "name_taken", Path(taken).name))
                self.assertEqual(self.files(), before)
                (self.dir / taken).unlink()

    def test_a_file_that_will_not_move_puts_the_others_back(self):
        self.make("cat.safetensors", "cat.info", "cat.anomalous.json", "cat.preview.png")
        before, rename = self.files(), os.rename

        def held(source, dest):
            if source.endswith("cat.preview.png"):
                raise PermissionError("held")
            rename(source, dest)

        with mock.patch.object(sidecars.os, "rename", side_effect=held):
            self.assertEqual(self.rename("cat.safetensors", "dog", custom_notes="new words")["status"], "error")
        self.assertEqual(self.files(), before)

    def test_edits_that_cannot_be_written_take_the_rename_back(self):
        self.make("cat.safetensors", "cat.preview.png")
        before = self.files()
        with mock.patch.object(model_metadata, "atomic_write_json", side_effect=OSError("disk full")):
            self.assertEqual(self.rename("cat.safetensors", "dog")["message"], "disk full")
        self.assertEqual(self.files(), before)

    def test_two_models_of_one_name_both_keep_the_cover_and_the_notes(self):
        self.make("cat.safetensors", "cat.gguf", "cat.info", "cat.preview.png", "cat.anomalous.json")
        before = self.files()
        self.assertEqual(self.rename("cat.gguf", "dog")["status"], "success")
        files = self.files()
        self.assertEqual({name: text for name, text in files.items() if name.startswith("cat")}, {name: text for name, text in before.items() if name != "cat.gguf"})
        self.assertEqual((files["dog.gguf"], files["dog.preview.png"], files["dog.info"]), (before["cat.gguf"], before["cat.preview.png"], before["cat.info"]))
        self.assertEqual(json.loads(files["dog.anomalous.json"]), {"from": "cat.anomalous.json", "custom_name": "dog"})

    def test_a_copy_that_fails_leaves_no_half_copies(self):
        self.make("cat.safetensors", "cat.gguf", "cat.info", "cat.preview.png")
        before = self.files()

        def full(source, dest):
            Path(dest).write_text("half", encoding="utf-8")
            if dest.endswith(".png"):
                raise OSError("disk full")

        with mock.patch.object(sidecars.shutil, "copy2", side_effect=full):
            self.assertEqual(self.rename("cat.gguf", "dog")["status"], "error")
        self.assertEqual(self.files(), before)

    @unittest.skipUnless(IGNORES_CASE, "a file system where cat and Cat are one file")
    def test_only_upper_and_lower_case(self):
        self.make("cat.safetensors", "cat.info", "cat.preview.png")
        self.assertEqual(self.rename("cat.safetensors", "Cat")["new_filename"], "Cat.safetensors")
        self.assertEqual(sorted(self.files()), ["Cat.anomalous.json", "Cat.info", "Cat.preview.png", "Cat.safetensors"])


if __name__ == "__main__":
    unittest.main()
