"""A preset saved over (api/preset_values.py): its name, tags and notes stay, the old file goes to the Recycle Bin and,
where that cannot be, nothing is written. The set saved with a card's own values follows an update and a restore, so
it never turns up as a preset nobody made; a preset the user made stays as it was."""
import asyncio
import copy
import json
import sys
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

from test_recipe_model_fix import RecipeModelFixTests, Request  # noqa: E402
from api import preset_values, recipes  # noqa: E402
from api.trash import TrashUnavailable  # noqa: E402
from api.workflow_schema import _parameter_signature  # noqa: E402


def _changed(card, value):
    workflow = copy.deepcopy(card["workflow"])
    workflow["nodes"][0]["widgets_values"][0] = value
    return workflow


class PresetSavedOver(RecipeModelFixTests):
    """Runs on the same temporary card and folders as the model fix's tests (setUp), not their tests."""

    def setUp(self):
        super().setUp()
        patcher = mock.patch.object(preset_values, "get_parameters_dir", return_value=str(self.presets))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.trashed = []

        def trash(path):
            self.trashed.append(json.loads(Path(path).read_text(encoding="utf-8")))
            Path(path).unlink()

        patcher = mock.patch.object(preset_values, "move_to_trash", side_effect=trash)
        self.trash = patcher.start()
        self.addCleanup(patcher.stop)

    def _save(self, file, name, workflow, **more):
        data = {"name": name, "recipe_filename": "tile.json", "workflow": workflow, "params": {},
                "parameter_signature": _parameter_signature(workflow), "timestamp": 1, **more}
        (self.presets / file).write_text(json.dumps(data), encoding="utf-8")

    def _read(self, file):
        return json.loads((self.presets / file).read_text(encoding="utf-8"))

    def _post(self, handler, payload):
        response = asyncio.run(handler(Request(payload)))
        return response.status, json.loads(response.text)

    def test_the_values_are_put_over_and_the_old_file_is_in_the_recycle_bin(self):
        self._save("p.json", "Night", self.card["workflow"], tags=["a"], notes="mine")
        new = _changed(self.card, "new words")
        status, _ = self._post(preset_values.api_update_parameter, {"filename": "p.json", "workflow": new, "params": {"x": 1}})
        self.assertEqual(status, 200)
        now = self._read("p.json")
        self.assertEqual((now["name"], now["tags"], now["notes"], now["recipe_filename"], now["params"]), ("Night", ["a"], "mine", "tile.json", {"x": 1}))
        self.assertEqual(now["workflow"], new)
        self.assertEqual(now["parameter_signature"], _parameter_signature(new))
        self.assertEqual([item["workflow"] for item in self.trashed], [self.card["workflow"]])

    def test_without_a_recycle_bin_nothing_is_written(self):
        self._save("p.json", "Night", self.card["workflow"])
        self.trash.side_effect = TrashUnavailable("none")
        status, answer = self._post(preset_values.api_update_parameter, {"filename": "p.json", "workflow": _changed(self.card, "x"), "params": {}})
        self.assertEqual(status, 500)
        self.assertIn("回收站", answer["message"])
        self.assertEqual(self._read("p.json")["workflow"], self.card["workflow"])
        self.assertEqual([path.name for path in self.presets.iterdir() if path.name.startswith(".parameter")], [])

    def test_only_a_preset_of_that_name(self):
        for payload in ({"filename": "../tile.json", "workflow": {}}, {"filename": "p.json", "workflow": []}, {"filename": "p.txt", "workflow": {}}):
            self.assertEqual(self._post(preset_values.api_update_parameter, payload)[0], 400)
        self.assertEqual(self._post(preset_values.api_update_parameter, {"filename": "gone.json", "workflow": {}})[0], 404)

    def test_the_cards_own_set_follows_an_update_and_a_restore(self):
        own = self.card["workflow"]
        self._save("own.json", self.card["name"], own)
        self._save("made.json", "Made by hand", own)
        new = _changed(self.card, "new words")
        status, _ = self._post(recipes.api_update_recipe, {**self.card, "filename": "tile.json", "workflow": new})
        self.assertEqual(status, 200)
        self.assertEqual(self._read("own.json")["workflow"]["nodes"][0]["widgets_values"][0], "new words")
        self.assertEqual(self._read("made.json")["workflow"], own, "a preset the user made stays")
        version = next((self.recipes / ".history").rglob("version_*.json")).name
        status, _ = self._post(recipes.api_restore_recipe_version, {"filename": "tile.json", "version": version})
        self.assertEqual(status, 200)
        self.assertEqual(_parameter_signature(self._read("own.json")["workflow"]), _parameter_signature(own))


# the fix's own tests run in their own module, not twice
for _name in [name for name in dir(RecipeModelFixTests) if name.startswith("test_")]:
    setattr(PresetSavedOver, _name, None)
del RecipeModelFixTests
