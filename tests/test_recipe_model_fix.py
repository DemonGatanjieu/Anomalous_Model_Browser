"""Putting another local file in place of a model a saved workflow names (api/recipe_model_fix.py): the value
swapped everywhere the card names it (nodes, a subgraph, a Power Lora Loader row, the saved values, the hash
records, the reading view, the model references with their notes), the card's old state kept in its version
history and restored from there, other cards and presets untouched, only a value ComfyUI lists taken, and the
cards naming a value listed for a sync. Also: a model patch loader's and the LLLite node's files are references."""
import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PLUGIN_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLUGIN_DIR.parents[1]))
sys.path.insert(0, str(PLUGIN_DIR))

from api import preset_model_sync, recipe_model_fix, recipe_store, recipes  # noqa: E402

OLD = "animaTileRepair_v20.safetensors"
NEW = "dedup/animaTileRepair_v20 (2).safetensors"
SAME = "a" * 64
OTHER = "b" * 64


class Request:
    def __init__(self, payload):
        self.payload = payload

    async def json(self):
        return self.payload


def _card():
    lora_rows = [{"on": True, "lora": OLD, "strength": 1}, {"on": True, "lora": "keep.safetensors", "strength": 0.5}]
    return {
        "name": "Tile repair",
        "workflow": {
            "nodes": [
                {"id": 1, "type": "UNETLoader", "widgets_values": ["anima/anima-base.safetensors", "default"]},
                {"id": 2, "type": "ModelPatchLoader", "widgets_values": [OLD]},
                {"id": 3, "type": "Power Lora Loader (rgthree)", "widgets_values": [{}, *lora_rows, {}, ""]},
                {"id": 4, "type": "AnimaLLLiteApply_sdscripts", "widgets_values": ["lllite/lineart.safetensors", 1, 0, 1, True]},
                {"id": 5, "type": "CLIPTextEncode", "widgets_values": ["a fox, " + OLD]},
            ],
            "definitions": {"subgraphs": [{"id": "s", "nodes": [{"id": 7, "type": "ModelPatchLoader", "widgets_values": [OLD]}]}]},
            "extra": {"anomalous_hashes": {f"2_{OLD}": {"hash": SAME, "size": 9}, OLD: OTHER, f"9_{OLD}": SAME,
                                           "lllite/lineart.safetensors": {"hash": OTHER}}},
        },
        "params": {"models": [OLD, "anima/anima-base.safetensors"], "focusParams": [{"node": "2", "type": "ModelPatchLoader", "widget": "name", "note": "keep " + OLD}],
                   "model_references": [{"node_id": 2, "widget_index": 0, "saved_value": OLD, "category": "model_patch",
                                         "user_note": "the tile one", "identity": {"status": "verified", "sha256": SAME}}]},
        "reading_view": {"version": 1, "blocks": [{"type": "models", "items": [{"node": "2", "value": OLD}, {"node": "1", "value": "anima/anima-base.safetensors"}]}]},
    }


class RecipeModelFixTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.recipes = self.root / "recipes"
        self.recipes.mkdir()
        self.presets = self.root / "anomalous_parameters"
        self.presets.mkdir()
        self.models = self.root / "models" / "model_patches"
        (self.models / "dedup").mkdir(parents=True)
        self.file = self.models / "dedup" / "animaTileRepair_v20 (2).safetensors"
        self.file.write_bytes(b"123456789")
        listed = {"model_patches": ["dedup\\animaTileRepair_v20 (2).safetensors", "other.safetensors"], "loras": ["keep.safetensors"]}
        self.hash = SAME
        fp = recipe_model_fix.folder_paths
        for patcher in (
            mock.patch.object(fp, "folder_names_and_paths", {"model_patches": ([str(self.models)], set()), "loras": ([], set()), "controlnet": ([], set())}),
            mock.patch.object(fp, "get_filename_list", side_effect=lambda folder: listed.get(folder, [])),
            mock.patch.object(fp, "get_full_path", side_effect=lambda folder, value: str(self.models / value.replace("\\", "/"))),
            mock.patch.object(recipe_model_fix, "get_metadata", side_effect=lambda path: {"hash": self.hash}),
            mock.patch.object(recipe_model_fix, "get_recipes_dir", return_value=str(self.recipes)),
            mock.patch.object(recipes, "get_recipes_dir", return_value=str(self.recipes)),
            mock.patch.object(recipe_model_fix, "may_change", return_value=True),
            mock.patch.object(preset_model_sync, "get_parameters_dir", return_value=str(self.presets)),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.card = _card()
        self._write("tile.json", self.card)
        self.other = _card()
        self.other["name"] = "Another"
        self._write("another.json", self.other)
        self.preset = {"name": "Night", "values": {"2": {"name": OLD}}}
        (self.presets / "tile.json").write_text(json.dumps(self.preset), encoding="utf-8")

    def _write(self, name, data):
        (self.recipes / name).write_text(json.dumps(data), encoding="utf-8")

    def _read(self, name):
        return json.loads((self.recipes / name).read_text(encoding="utf-8"))

    def _history(self, name="tile"):
        folder = self.recipes / ".history" / name
        return sorted(folder.glob("*.json")) if folder.is_dir() else []

    def _fix(self, filename="tile.json", to=NEW, folders=("model_patches",), old=OLD):
        payload = {"filename": filename, "fixes": [{"from": old, "to": to, "folders": list(folders)}]}
        response = asyncio.run(recipe_model_fix.api_recipe_model_fix(Request(payload)))
        return response.status, json.loads(response.text)

    def test_the_file_goes_in_everywhere_the_card_names_it(self):
        status, body = self._fix(to=NEW)  # slashes either way: the value as ComfyUI lists it is the one put in
        self.assertEqual(status, 200, body)
        listed = "dedup\\animaTileRepair_v20 (2).safetensors"
        self.assertEqual(body["fixed"], [{"from": OLD, "to": listed}])
        card = self._read("tile.json")
        nodes = {node["id"]: node for node in card["workflow"]["nodes"]}
        self.assertEqual(nodes[2]["widgets_values"], [listed])
        self.assertEqual(card["workflow"]["definitions"]["subgraphs"][0]["nodes"][0]["widgets_values"], [listed], "inside a subgraph too")
        self.assertEqual(nodes[3]["widgets_values"][1]["lora"], listed, "a Power Lora Loader row")
        self.assertEqual(nodes[3]["widgets_values"][2]["lora"], "keep.safetensors")
        self.assertEqual(nodes[5]["widgets_values"], ["a fox, " + OLD], "a prompt naming it is not the model")
        self.assertEqual(card["params"]["models"], [listed, "anima/anima-base.safetensors"])
        self.assertEqual(card["params"]["focusParams"], [{"node": "2", "type": "ModelPatchLoader", "widget": "name", "note": "keep " + OLD}], "a note naming it is the person's words")
        hashes = card["workflow"]["extra"]["anomalous_hashes"]
        self.assertEqual(hashes[f"2_{listed}"], {"hash": SAME, "size": 9}, "the same file: its record kept")
        self.assertEqual(hashes[listed], {"hash": SAME, "size": 9}, "another file was recorded: now the new one's")
        self.assertEqual(hashes[f"9_{OLD}"], SAME, "no node 9: not this value's record")
        self.assertNotIn(f"2_{OLD}", hashes)
        self.assertEqual(card["reading_view"]["blocks"][0]["items"], [{"node": "2", "value": listed}, {"node": "1", "value": "anima/anima-base.safetensors"}])
        references = {(reference["node_id"], reference["saved_value"]): reference for reference in card["params"]["model_references"]}
        self.assertFalse([key for key in references if key[1] == OLD])
        self.assertEqual(references[(3, listed)]["category"], "lora")
        self.assertEqual(references[(2, listed)]["user_note"], "the tile one", "its note goes with it")
        self.assertEqual(references[(2, listed)]["identity"]["sha256"], SAME)
        self.assertEqual(references[(2, listed)]["category"], "model_patch")
        self.assertEqual(references[(4, "lllite/lineart.safetensors")]["category"], "controlnet", "the LLLite node's file is a reference")
        self.assertEqual(self._read("another.json"), self.other, "another card naming it is left as it was")
        self.assertEqual(json.loads((self.presets / "tile.json").read_text(encoding="utf-8")), self.preset, "its presets too")

    def test_its_old_state_is_kept_and_restored(self):
        self._fix()
        versions = self._history()
        self.assertEqual(len(versions), 1)
        kept = json.loads(versions[0].read_text(encoding="utf-8"))
        note = kept.pop(recipe_store.HISTORY_NOTE)
        self.assertEqual(kept, self.card, "the card as it was, unchanged")
        self.assertEqual((note["kind"], note["fixes"]), ("model_fix", [{"from": OLD, "to": "dedup\\animaTileRepair_v20 (2).safetensors"}]), "why it was kept")
        request = Request({"filename": "tile.json", "version": versions[0].name})
        response = asyncio.run(recipes.api_restore_recipe_version(request))
        self.assertEqual(response.status, 200, response.text)
        card = self._read("tile.json")
        self.assertEqual(card["workflow"]["nodes"][1]["widgets_values"], [OLD])
        self.assertEqual([item["value"] for item in card["reading_view"]["blocks"][0]["items"]], [OLD, "anima/anima-base.safetensors"])
        self.assertEqual(card["workflow"]["extra"]["anomalous_hashes"], self.card["workflow"]["extra"]["anomalous_hashes"])

    def test_a_file_of_another_hash_replaces_the_records(self):
        self.hash = OTHER
        self._fix()
        hashes = self._read("tile.json")["workflow"]["extra"]["anomalous_hashes"]
        listed = "dedup\\animaTileRepair_v20 (2).safetensors"
        self.assertEqual(hashes[f"2_{listed}"], {"hash": OTHER, "size": 9})
        self.assertEqual(hashes[listed], OTHER, "the record already said the new file's hash: kept")

    def test_refused_without_a_write(self):
        before = (self.recipes / "tile.json").read_bytes()
        for to, folders in [("../tile.json", ["model_patches"]), (str(self.file), ["model_patches"]), ("missing.safetensors", []),
                            ("keep.safetensors", ["model_patches"]), (NEW, ["not_a_folder"])]:
            status, body = self._fix(to=to, folders=folders)
            self.assertEqual(status, 400, (to, body))
        status, body = self._fix(old="never-named.safetensors")
        self.assertEqual((status, body["message"]), (400, "The workflow does not name that model"))
        status, _ = self._fix(filename="../outside.json")
        self.assertEqual(status, 400)
        status, _ = self._fix(filename="gone.json")
        self.assertEqual(status, 404)
        with mock.patch.object(recipe_model_fix, "may_change", return_value=False):
            status, _ = self._fix()
        self.assertEqual(status, 403)
        self.assertEqual((self.recipes / "tile.json").read_bytes(), before)
        self.assertEqual(self._history(), [], "nothing kept when nothing changed")

    def test_a_folder_by_its_old_name(self):
        # what the hash lookup answers for a diffusion model: "unet", which ComfyUI lists as diffusion_models
        fp = recipe_model_fix.folder_paths
        with mock.patch.object(fp, "folder_names_and_paths", {"diffusion_models": ([], set())}), \
                mock.patch.object(fp, "get_filename_list", side_effect=lambda folder: {"diffusion_models": ["here.safetensors"]}[folder]):
            self.assertEqual(recipe_model_fix._listed_value(["unet"], "here.safetensors"), ("diffusion_models", "here.safetensors"))
            with self.assertRaises(ValueError):
                recipe_model_fix._listed_value(["nowhere"], "here.safetensors")

    def test_no_folder_known_looks_in_every_listed_one(self):
        status, body = self._fix(to="dedup/animaTileRepair_v20 (2).safetensors", folders=[])
        self.assertEqual(status, 200, body)

    def test_the_cards_naming_a_value(self):
        self._write("unrelated.json", {"name": "Unrelated", "workflow": {"nodes": [{"id": 1, "type": "LoraLoader", "widgets_values": ["x.safetensors", 1, 1]}]}})
        lora_only = {"name": "Rows", "workflow": {"nodes": [{"id": 3, "type": "Power Lora Loader (rgthree)", "widgets_values": [{"on": True, "lora": OLD}]}]}}
        self._write("rows.json", lora_only)
        response = asyncio.run(recipe_model_fix.api_recipe_model_users(Request({"values": [OLD, "nobody.safetensors"]})))
        cards = {card["filename"]: card for card in json.loads(response.text)["cards"]}
        self.assertEqual(sorted(cards), ["another.json", "rows.json", "tile.json"])
        self.assertEqual(cards["tile.json"]["values"], [{"value": OLD, "sha256": SAME}], "the hash its reference recorded")
        self.assertEqual(cards["rows.json"]["values"], [{"value": OLD, "sha256": ""}], "none recorded")
        self.assertEqual(cards["tile.json"]["name"], "Tile repair")
        bad = asyncio.run(recipe_model_fix.api_recipe_model_users(Request({"values": []})))
        self.assertEqual(bad.status, 400)


if __name__ == "__main__":
    unittest.main()
