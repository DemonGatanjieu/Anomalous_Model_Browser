"""The plugin's own JSON files when one cannot be read (cut short, a slip in a hand edit): what is in it is kept
beside the new one, never written over (path_utils.atomic_write_json, config.change_settings)."""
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

import model_sidecars as sidecars  # noqa: E402
from api import activity_log, config, folder_types, path_utils, sidecar_layout, usage_ledger  # noqa: E402

BROKEN = '{"CIVITAI_API_KEY": "kept-key", "NETWORK_PROXY": "", "folder_types_config": [1],}'  # one comma too many


class Asked(dict):
    def __init__(self, body):
        super().__init__()
        self.body = body

    async def json(self):
        return self.body


class UnreadableFileTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        self.file = self.dir / "config.json"
        self.enterContext(mock.patch.object(folder_types, "config_path", return_value=str(self.file)))

    def save(self, **body):
        return json.loads(asyncio.run(config.api_save_config(Asked(body))).text)

    def kept(self, name="config.json"):
        return [path for path in self.dir.iterdir() if path.name.startswith(name + ".unreadable-")]

    def test_a_broken_settings_file_is_kept_and_named(self):
        self.file.write_text(BROKEN, encoding="utf-8")
        answer = self.save(deepl_key="new")
        [kept] = self.kept()
        self.assertEqual((answer["status"], answer["kept_aside"]), ("ok", kept.name))
        self.assertEqual(kept.read_text(encoding="utf-8"), BROKEN)
        self.assertTrue(kept.name.endswith(".bak"))  # .gitignore leaves *.bak out: there are keys in it
        self.assertEqual(json.loads(self.file.read_text(encoding="utf-8")), {"DEEPL_API_KEY": "new"})
        self.assertIsNone(self.save(deepl_key="newer")["kept_aside"])  # the new file is a good one
        self.assertEqual(len(self.kept()), 1)

    def test_a_good_settings_file_keeps_everything_else_in_it(self):
        self.file.write_text(json.dumps({"CIVITAI_API_KEY": "k", "SOMETHING": 1}), encoding="utf-8")
        self.assertIsNone(self.save(deepl_key=" d ")["kept_aside"])
        self.assertEqual(json.loads(self.file.read_text(encoding="utf-8")), {"CIVITAI_API_KEY": "k", "SOMETHING": 1, "DEEPL_API_KEY": "d"})
        self.assertEqual(self.kept(), [])

    def test_a_settings_file_that_cannot_be_opened_is_left_alone(self):
        self.file.mkdir()  # opening it fails, as with a file another program holds
        self.assertEqual(self.save(deepl_key="new")["status"], "error")
        self.assertEqual(os.listdir(self.dir), ["config.json"])

    def test_choosing_where_side_files_go_keeps_a_broken_settings_file(self):
        self.file.write_text(BROKEN, encoding="utf-8")
        with mock.patch.object(sidecars, "CONFIG_PATH", str(self.file)), mock.patch.object(sidecar_layout, "_models", return_value=[]):
            answer = sidecar_layout.apply("hidden")
        [kept] = self.kept()
        self.assertEqual(answer["kept_aside"], kept.name)
        self.assertIn("kept-key", kept.read_text(encoding="utf-8"))

    def test_a_record_cut_short_is_kept(self):
        for module, path_name, memory, name, text, write in (
                (activity_log, "log_path", "_entries", "log.json", '[{"id": "a", "action": "x"}, {"id": "b"', lambda: activity_log.add_entry("user", "test")),
                (usage_ledger, "ledger_path", "_ledger", "ledger.json", '{"started": 1, "types": {"KSampler": [1, 500]},', usage_ledger._save)):
            path = self.dir / name
            path.write_text(text, encoding="utf-8")
            with self.subTest(name), mock.patch.object(module, path_name, return_value=str(path)), mock.patch.object(module, memory, None):
                write()
                self.assertEqual([kept.read_text(encoding="utf-8") for kept in self.kept(name)], [text])
                json.loads(path.read_text(encoding="utf-8"))

    def test_only_a_file_someone_else_wrote_is_read_again_before_writing(self):
        path = str(self.dir / "own.json")
        path_utils.atomic_write_json(path, {"a": 1})
        with mock.patch.object(path_utils.json, "load", side_effect=AssertionError("read again")):
            path_utils.atomic_write_json(path, {"a": 2})
        Path(path).write_text("[1, 2, 3]", encoding="utf-8")  # another kind of thing: its readers take it for empty
        self.assertTrue(path_utils.atomic_write_json(path, {"a": 3}))
        self.assertEqual([kept.read_text(encoding="utf-8") for kept in self.kept("own.json")], ["[1, 2, 3]"])

    def test_when_it_cannot_be_moved_aside_nothing_is_written(self):
        self.file.write_text(BROKEN, encoding="utf-8")
        with mock.patch.object(path_utils.os, "rename", side_effect=PermissionError("held")):
            self.assertEqual(self.save(deepl_key="new")["status"], "error")
        self.assertEqual(self.file.read_text(encoding="utf-8"), BROKEN)
        self.assertEqual(os.listdir(self.dir), ["config.json"])


if __name__ == "__main__":
    unittest.main()
