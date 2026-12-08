"""A card's presets kept in step with a missing-model fix (api/preset_model_sync.py) and its kept versions
(api/recipe_store.py): a preset holding the dead file in the same slot follows the fix (its signature again the
card's, so the companion preset saved with the card's values stays hidden), one holding another model stays;
restoring the version kept before the fix puts the presets back, restoring the backup makes the fix again; an
older card fixed before presets followed still has them found and aligned on request. A version is kept only
when the workflow or its default values change, never for a name or tags, and says why."""
import asyncio
import copy
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from test_recipe_model_fix import NEW, OLD, SAME, RecipeModelFixTests, Request, _card  # noqa: E402
from api import recipe_model_fix, recipe_store, recipes  # noqa: E402
from api.workflow_schema import _parameter_signature  # noqa: E402

LISTED = "dedup\\animaTileRepair_v20 (2).safetensors"


def _preset(card, name, recipe="tile.json", value=OLD):
    workflow = copy.deepcopy(card["workflow"])
    workflow["nodes"][1]["widgets_values"] = [value]
    return {"name": name, "recipe_filename": recipe, "workflow": workflow, "params": {"models": [value]},
            "parameter_signature": _parameter_signature(workflow), "timestamp": 1}


class PresetsFollowTheFix(RecipeModelFixTests):
    """Runs on the same temporary card, folders and patches as the fix's tests (setUp), not their tests."""

    def setUp(self):
        super().setUp()
        self._save_preset("companion.json", _preset(self.card, "Same as the card"))
        self._save_preset("own.json", _preset(self.card, "Another model", value="other.safetensors"))
        self._save_preset("elsewhere.json", _preset(self.card, "Another card's", recipe="another.json"))

    def _save_preset(self, name, data):
        (self.presets / name).write_text(json.dumps(data), encoding="utf-8")

    def _preset_now(self, name):
        return json.loads((self.presets / name).read_text(encoding="utf-8"))

    def _restore(self, version):
        response = asyncio.run(recipes.api_restore_recipe_version(Request({"filename": "tile.json", "version": version})))
        self.assertEqual(response.status, 200, response.text)
        return json.loads(response.text)

    def test_the_presets_on_the_dead_file_follow(self):
        before_elsewhere = self._preset_now("elsewhere.json")
        status, body = self._fix()
        self.assertEqual((status, body["presets"]), (200, 2), body)
        companion = self._preset_now("companion.json")
        self.assertEqual(companion["workflow"]["nodes"][1]["widgets_values"], [LISTED])
        self.assertEqual(companion["workflow"]["definitions"]["subgraphs"][0]["nodes"][0]["widgets_values"], [LISTED], "its subgraph too")
        self.assertEqual(companion["workflow"]["nodes"][2]["widgets_values"][1]["lora"], LISTED, "a Power Lora Loader row too")
        self.assertEqual(companion["params"]["models"], [LISTED])
        self.assertIn(f"2_{LISTED}", companion["workflow"]["extra"]["anomalous_hashes"])
        card = self._read("tile.json")
        self.assertEqual(companion["parameter_signature"], card["parameter_signature"], "the same values as the card again: no zombie preset")
        own = self._preset_now("own.json")
        self.assertEqual(own["workflow"]["nodes"][1]["widgets_values"], ["other.safetensors"], "a preset holding another model in that slot keeps it")
        self.assertEqual(own["workflow"]["nodes"][2]["widgets_values"][1]["lora"], LISTED, "… its other slots on the dead file follow")
        self.assertEqual(self._preset_now("elsewhere.json"), before_elsewhere, "another card's preset too")
        self.assertGreater(card["updated_timestamp"], self.card.get("updated_timestamp", 0), "the card says when it changed")

        # restoring the version kept before the fix puts the preset back; restoring the backup makes the fix again
        history = recipe_store._list_recipe_history(str(self.recipes), "tile.json")
        self.assertEqual([entry["reason"]["kind"] for entry in history], ["model_fix"])
        self.assertEqual(history[0]["reason"]["presets"], 2)
        self.assertEqual(self._restore(history[0]["version"])["presets"], 2)
        companion = self._preset_now("companion.json")
        self.assertEqual(companion["workflow"]["nodes"][1]["widgets_values"], [OLD])
        self.assertEqual(companion["workflow"]["extra"]["anomalous_hashes"], self.card["workflow"]["extra"]["anomalous_hashes"], "its hash records as they were")
        self.assertEqual(companion["parameter_signature"], self._read("tile.json")["parameter_signature"])
        history = recipe_store._list_recipe_history(str(self.recipes), "tile.json")
        self.assertEqual([entry["reason"]["kind"] for entry in history], ["restore", "model_fix"], "the backup before the restore, newest first")
        self.assertEqual(self._restore(history[0]["version"])["presets"], 2)
        self.assertEqual(self._preset_now("companion.json")["workflow"]["nodes"][1]["widgets_values"], [LISTED])

    def test_a_model_this_computer_has_is_not_replaced(self):
        status, body = self._fix(old="other.safetensors")
        self.assertEqual((status, body["message"]), (400, "That model is on this computer"))

    def test_an_older_fix_leaves_presets_found_and_aligned(self):
        # fixed before presets followed: the card holds the new file, a kept version the dead one, the preset still the dead one
        fixed = _card()
        for node in fixed["workflow"]["nodes"]:
            if node["id"] == 2:
                node["widgets_values"] = [LISTED]
        self._write("tile.json", fixed)
        recipe_store._archive_recipe(str(self.recipes), "tile.json", self.card, {"kind": "model_fix"})
        self._save_preset("stray.json", _preset(self.card, "Stray", value="never-held.safetensors"))
        found = recipe_model_fix.stale_presets(str(self.recipes), "tile.json")
        self.assertEqual([(entry["file"], entry["swaps"]) for entry in found], [("companion.json", [{"from": OLD, "to": LISTED}])],
                         "only the slot the card once held the dead file in; another dead file stays the preset's")
        response = asyncio.run(recipe_model_fix.api_recipe_stale_presets(Request({"filename": "tile.json", "align": True})))
        self.assertEqual(response.status, 200, response.text)
        self.assertEqual(self._preset_now("companion.json")["workflow"]["nodes"][1]["widgets_values"], [LISTED])
        self.assertEqual(recipe_model_fix.stale_presets(str(self.recipes), "tile.json"), [], "nothing left to align")
        self.assertEqual(self._preset_now("stray.json")["workflow"]["nodes"][1]["widgets_values"], ["never-held.safetensors"])

    def test_a_version_only_when_the_workflow_changes(self):
        def update(**changes):
            payload = {**copy.deepcopy(self._read("tile.json")), **changes, "filename": "tile.json"}
            response = asyncio.run(recipes.api_update_recipe(Request(payload)))
            self.assertEqual(response.status, 200, response.text)

        update(name="Tile repair, renamed", tags=["anima"], notes="a note")
        self.assertEqual(self._history(), [], "a name, tags and notes keep no version")
        workflow = copy.deepcopy(self._read("tile.json")["workflow"])
        workflow["nodes"][4]["widgets_values"] = ["a cat"]
        update(workflow=workflow)
        history = recipe_store._list_recipe_history(str(self.recipes), "tile.json")
        self.assertEqual([entry["reason"]["kind"] for entry in history], ["workflow"], "a default value changed: one version, saying so")
        self.assertGreater(history[0]["archived_at"], 0)
        update(name="Renamed again")
        self.assertEqual(len(self._history()), 1)
        version = asyncio.run(recipes.api_get_recipe_version(type("Q", (), {"query": {"filename": "tile.json", "version": history[0]["version"]}})()))
        self.assertNotIn(recipe_store.HISTORY_NOTE, json.loads(version.text)["data"], "the note is the history's, not the card's")


# the fix's own tests run in their own module, not twice
for _name in [name for name in dir(RecipeModelFixTests) if name.startswith("test_")]:
    setattr(PresetsFollowTheFix, _name, None)
del RecipeModelFixTests
