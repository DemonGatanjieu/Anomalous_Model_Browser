"""Listing every combo and every workflow: files in the folder are read as they are, in name order (combos), an
unreadable one skipped and counted; a link is followed only when it points inside the folder."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PLUGIN_DIR = Path(__file__).resolve().parents[1]
COMFY_ROOT = PLUGIN_DIR.parents[1]
sys.path.insert(0, str(COMFY_ROOT))
sys.path.insert(0, str(PLUGIN_DIR))

from api import notebooks, recipe_store  # noqa: E402


def _write(folder, name, data):
    (Path(folder) / name).write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")


def _file_link(link, target):
    """A file symlink; False when this computer will not make one (no Developer Mode / rights)."""
    try:
        os.symlink(target, link)
        return True
    except (OSError, NotImplementedError):
        return False


class SavedListTests(unittest.TestCase):
    def test_combos_in_name_order_and_a_broken_one_counted(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(notebooks, "get_notebooks_dir", return_value=folder):
            _write(folder, "b.json", {"name": "Second"})
            _write(folder, "a.json", {"name": "First", "source_image": {"filename": "x.png", "subfolder": ""}})
            _write(folder, "c.json", "{not json")
            _write(folder, ".hidden.json", {"name": "Hidden"})
            _write(folder, "notes.txt", "not a combo")
            warnings = {}
            listed = notebooks._list_notebooks(warnings)
        self.assertEqual([item["filename"] for item in listed], ["a.json", "b.json"])
        self.assertEqual([item["name"] for item in listed], ["First", "Second"])
        self.assertEqual(warnings["skipped_combos"], {"count": 1, "first_file": "c.json"})

    def test_combos_route_says_what_it_could_not_read(self):
        # The Combos page shows the count and the first file (GET /anomalous/notebooks skipped_combos).
        from types import SimpleNamespace
        import asyncio
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(notebooks, "get_notebooks_dir", return_value=folder):
            _write(folder, "good.json", {"name": "Good"})
            _write(folder, "broken.json", "{")
            with self.assertLogs(notebooks.__name__, level="WARNING"):
                response = asyncio.run(notebooks.api_get_notebooks(SimpleNamespace(query={})))
            data = json.loads(response.text)
            _write(folder, "broken.json", {"name": "Mended"})
            mended = json.loads(asyncio.run(notebooks.api_get_notebooks(SimpleNamespace(query={}))).text)
        self.assertEqual([item["name"] for item in data["notebooks"]], ["Good"])
        self.assertEqual(data["skipped_combos"], {"count": 1, "first_file": "broken.json"})
        self.assertNotIn("skipped_combos", mended)

    def test_card_payload_and_full_detail_have_separate_contracts(self):
        import asyncio
        from types import SimpleNamespace
        data = {"kind": "nodes", "values": {"m": "model.gguf", "t": "a" * 300},
                "structure": {"slots": [{"id": "m", "kind": "model"}, {"id": "t", "kind": "text"}],
                              "nodes": [{"type": "Loader", "widgets": [["strength", -0.51]]}]}}
        def read(query):
            return json.loads(asyncio.run(notebooks.api_get_notebooks(SimpleNamespace(query=query))).text)
        with tempfile.TemporaryDirectory() as root, mock.patch.object(notebooks, "get_notebooks_dir", return_value=root):
            _write(root, "test.json", data)
            _write(root, "broken.json", {"kind": "nodes", "structure": {"slots": 4}})
            result = read({"summary": "1"})
            self.assertEqual(result["skipped_combos"]["first_file"], "broken.json")
            note, = result["notebooks"]
            self.assertEqual(note["card"]["models"], ["model.gguf"])
            self.assertNotIn("structure", note["card"])
            self.assertNotIn("data", note)
            self.assertEqual(len(note["card"]["prompt"]), 192)
            self.assertEqual(read({"filename": note["filename"]})["notebook"]["data"], data)
            self.assertEqual(read({})["notebooks"][-1]["data"], data)

    def test_search_index_tracks_duplicate_names_and_external_changes(self):
        from api import mcp_tools
        with tempfile.TemporaryDirectory() as root, mock.patch.object(notebooks, "get_notebooks_dir", return_value=root):
            for file in ("a.json", "b.json"):
                _write(root, file, {"name": "Forest", "promptEn": "blue moon"})
            self.assertEqual(mcp_tools.list_combos("Forest", limit=1)["total_matches"], 2)
            self.assertEqual(mcp_tools.list_combos("moon blue")["total_matches"], 2)
            _write(root, "a.json", {"name": "New", "promptEn": "rain"})
            (Path(root) / "b.json").unlink()
            self.assertEqual(mcp_tools.list_combos("moon")["total_matches"], 0)
            self.assertEqual(mcp_tools.list_combos("rain")["combos"][0]["name"], "New")

    def test_workflows_listed_newest_first_without_their_graph(self):
        with tempfile.TemporaryDirectory() as folder:
            _write(folder, "old.json", {"name": "Old", "timestamp": 1, "workflow": {"nodes": []}})
            _write(folder, "new.json", {"name": "New", "timestamp": 2, "workflow": {"nodes": []}})
            _write(folder, "bad.json", "[1, 2")
            listed = recipe_store._list_recipes(folder)
        self.assertEqual([item["data"]["name"] for item in listed], ["New", "Old"])
        self.assertNotIn("workflow", listed[0]["data"])

    def test_a_link_out_of_the_folder_is_not_read(self):
        with tempfile.TemporaryDirectory() as root:
            inside, outside = Path(root) / "combos", Path(root) / "elsewhere"
            inside.mkdir()
            outside.mkdir()
            _write(outside, "secret.json", {"name": "Outside"})
            _write(inside, "mine.json", {"name": "Mine"})
            if not _file_link(inside / "link.json", outside / "secret.json"):
                self.skipTest("this computer does not make file links")
            if _file_link(inside / "near.json", inside / "mine.json"):
                expected = ["link.json", "mine.json", "near.json"]
            else:
                expected = ["link.json", "mine.json"]
            with mock.patch.object(notebooks, "get_notebooks_dir", return_value=str(inside)):
                warnings = {}
                combos = notebooks._list_notebooks(warnings)
            workflows = recipe_store._list_recipes(str(inside))
        names = [item["name"] for item in combos]
        self.assertNotIn("Outside", names)
        self.assertIn("Mine", names)
        self.assertEqual(warnings["skipped_combos"]["first_file"], "link.json")
        self.assertEqual(len(combos), len(expected) - 1)
        self.assertNotIn("Outside", [item["data"].get("name") for item in workflows])


if __name__ == "__main__":
    unittest.main()
