"""A run's seed is no value of its own, whichever node holds it: a workflow finds the pictures it made with RandomNoise,
rgthree's Seed or any other node, and what an earlier rule kept in cards and presets is read by today's rule, the files
left as they are. A number that was chosen counts, also in a Primitive with ComfyUI's after-run choice beside it."""
import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image, PngImagePlugin

PLUGIN_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLUGIN_DIR.parents[1]))
sys.path.insert(0, str(PLUGIN_DIR))

from api import mcp_tools, parameters, recipe_images, recipe_store, recipes  # noqa: E402
from api.workflow_schema import _parameter_signature, _volatile_widget_indexes  # noqa: E402

# What the rule before this one gave for ksampler(): a card or preset of plain samplers keeps matching.
KSAMPLER_VALUE = "6175bb57e4d95bf49af04fbdcb61135b44141f0f4571e6877454e0583e40da94"
EARLIER = {"algorithm": "sha256-params-v1", "value": "0" * 64}


def workflow(*nodes):
    return {"nodes": [{"id": at + 1, "type": kind, "widgets_values": values} for at, (kind, values) in enumerate(nodes)], "links": []}


def ksampler(seed=7, steps=20):
    return workflow(("KSampler", [seed, "randomize", steps, 7, "euler", "normal", 1]),
                    ("KSamplerAdvanced", ["enable", seed, "fixed", steps, 7, "euler", "normal", 0, 10000, "disable"]))


def noise(seed, steps=20, after="randomize"):
    return workflow(("RandomNoise", [seed, after]), ("BasicScheduler", ["simple", steps, 1]))


def value(graph):
    return _parameter_signature(graph)["value"]


class Seeds(unittest.TestCase):
    def test_where_a_node_keeps_its_seed(self):
        for kind, values, seeds in (
            ("KSampler", [1, "fixed", 20, 7, "euler", "normal", 1], (0,)),
            ("KSamplerAdvanced", ["enable", 1, "fixed", 20], (1,)),
            ("RandomNoise", [1, "randomize"], (0,)), ("RandomNoise", [1, "fixed"], (0,)),
            ("GeminiImage2Node", ["words", "a model", 42, "randomize", "16:9"], (2,)),
            ("Seed (rgthree)", [-1, "", "", ""], (0,)),  # it takes the after-run choice away
            ("Two seeds", [1, "fixed", 5, 2, "increment"], (0, 3)),
            ("PrimitiveInt", [1024, "fixed"], ()), ("PrimitiveNode", [120, "fixed"], ()),  # a width, a number of steps
            ("PrimitiveInt", [1024, "randomize"], (0,)),
            ("CLIPTextEncode", ["fixed"], ()), ("SaveImage", ["randomize", "fixed"], ()), ("Switch", [True, "fixed"], ()),
            ("SeedVR2LoadDiTModel", [3, "cpu"], ()), ("Note", {"seed": 1}, ()), ("Reroute", None, ()),
        ):
            with self.subTest(kind=kind, values=values):
                self.assertEqual(tuple(_volatile_widget_indexes({"type": kind, "widgets_values": values})), seeds)

    def test_a_seed_by_its_name(self):
        def places(names, values):
            return _volatile_widget_indexes({"type": "a-subgraph", "widgets_values": values, "inputs": [
                {"name": "model", "link": 1}, *({"name": name, "widget": {"name": name}} for name in names)]})
        self.assertEqual(places(["text", "width", "noise_seed", "steps"], ["words", 1024, 5, 20]), (2,))
        self.assertEqual(places(["seed", "steps"], [5, "randomize", 20]), (0,))
        self.assertEqual(places(["noise_seed", "steps"], ["words", 1024, 5, 20]), ())  # some names only: whose is told by none
        self.assertEqual(places(["reseed", "seed"], [5, "words"]), ())

    def test_a_picture_names_its_values_beside_them(self):
        def places(names, values, inputs=()):
            return _volatile_widget_indexes({"type": "a-subgraph", "widgets_values": values, "widgets_values_named": dict(zip(names, values)), "inputs": list(inputs)})
        self.assertEqual(places(["text", "noise_seed", "steps"], ["words", 5, 20]), (1,))  # its inputs without a wire are not in the file
        self.assertEqual(places(["seed", "control_after_generate", "steps"], [5, "fixed", 20]), (0,))
        self.assertEqual(places(["seed"], [5, 20], [{"widget": {"name": "seed"}}, {"widget": {"name": "steps"}}]), (0,))  # not every value named: by the inputs

    def test_another_seed_is_the_same_set_of_values(self):
        self.assertEqual(value(noise(1)), value(noise(2)))
        self.assertNotEqual(value(noise(1)), value(noise(1, steps=30)))
        self.assertNotEqual(value(workflow(("PrimitiveInt", [512, "fixed"]))), value(workflow(("PrimitiveInt", [1024, "fixed"]))))

    def test_plain_samplers_match_as_before(self):
        self.assertEqual(value(ksampler()), KSAMPLER_VALUE)
        self.assertEqual(value(ksampler(seed=99)), KSAMPLER_VALUE)

    def test_a_save_after_a_run_keeps_no_version(self):
        self.assertFalse(recipe_store._workflow_changed({"workflow": noise(1)}, {"workflow": noise(2)}))
        self.assertTrue(recipe_store._workflow_changed({"workflow": noise(1)}, {"workflow": noise(1, steps=30)}))


class KeptBefore(unittest.TestCase):
    """Cards and presets saved under the earlier rule, with pictures made before and after."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.cards, self.presets, self.output = (Path(folder.name, name) for name in ("cards", "presets", "output"))
        for path in (self.cards, self.presets, self.output):
            path.mkdir()
        self._put(self.cards / "night.json", {"name": "Night", "workflow": noise(1), "params": {}, "parameter_signature": EARLIER, "timestamp": 1})
        self._put(self.presets / "own.json", {"name": "Night", "recipe_filename": "night.json", "workflow": noise(5), "parameter_signature": EARLIER})
        self._put(self.presets / "more.json", {"name": "Night 2", "recipe_filename": "night.json", "workflow": noise(1, steps=30),
                                               "parameter_signature": {**EARLIER, "value": "1" * 64}})
        for patch in (mock.patch.object(recipe_images.folder_paths, "get_output_directory", return_value=str(self.output), create=True),
                      mock.patch.object(parameters, "get_parameters_dir", return_value=str(self.presets)),
                      mock.patch.object(mcp_tools, "get_parameters_dir", return_value=str(self.presets)),
                      mock.patch.object(recipes, "get_recipes_dir", return_value=str(self.cards))):
            patch.start()
            self.addCleanup(patch.stop)

    @staticmethod
    def _put(path, data):
        path.write_text(json.dumps(data), encoding="utf-8")

    def _picture(self, name, graph):
        info = PngImagePlugin.PngInfo()
        info.add_text("workflow", json.dumps(graph))
        Image.new("RGB", (8, 8)).save(self.output / name, pnginfo=info)

    def _card(self, handler=recipes.api_get_recipe_full, **query):
        """The card (or a kept version) as the page is given it."""
        answer = asyncio.run(handler(mock.Mock(query={"filename": "night.json", **query})))
        return json.loads(answer.text)["data"]

    def test_a_card_finds_its_pictures_and_its_file_stays(self):
        before = (self.cards / "night.json").read_bytes()
        self._picture("one.png", noise(123))
        self._picture("two.png", noise(456))
        self._picture("other.png", noise(1, steps=30))
        signature = self._card()["parameter_signature"]["value"]
        found, read = recipe_images._pictures_by_signature({signature})
        self.assertEqual((found[signature]["count"], read), (2, 3))
        self.assertEqual((self.cards / "night.json").read_bytes(), before)
        listed = recipe_store._list_recipes(str(self.cards))[0]["data"]
        self.assertEqual(listed["parameter_signature"]["value"], signature)
        self.assertNotIn("workflow", listed)
        self.assertEqual(recipe_store._read_recipe(self.cards / "night.json")["parameter_signature"], EARLIER, "what is kept as a version is the card as it was")

    def test_a_kept_version_finds_them_too(self):
        kept = Path(recipe_store._history_dir(str(self.cards), "night.json", create=True), "version_1_a.json")
        self._put(kept, {"name": "Night", "workflow": noise(3, steps=30), "parameter_signature": EARLIER})
        version = self._card(recipes.api_get_recipe_version, version=kept.name)
        self.assertEqual(version["parameter_signature"]["value"], value(noise(1, steps=30)))

    def test_a_broken_file_takes_no_list_with_it(self):
        for at, nodes in enumerate(([{"type": "A", "widgets_values": [1, ["fixed"], {}], "inputs": 5}], [{"widgets_values": [None, "fixed"], "inputs": [5, {"widget": 5}]}],
                                    [None, 5, "x", {}], {"1": {"inputs": 5}}, 5)):
            self._put(self.cards / f"broken{at}.json", {"name": "Broken", "workflow": {"nodes": nodes}})
            self._put(self.presets / f"broken{at}.json", {"name": "Broken", "recipe_filename": "broken.json", "workflow": {"nodes": nodes}})
        self.assertEqual(len(recipe_store._list_recipes(str(self.cards))), 6)
        self.assertEqual(len(parameters._parameter_set_signatures(str(self.presets))["broken.json"]), 5)

    def test_the_set_of_a_cards_own_values_is_no_preset(self):
        own, more = value(noise(1)), value(noise(1, steps=30))
        self.assertEqual(sorted(parameters._parameter_set_signatures(str(self.presets))["night.json"]), sorted([own, more]))
        read = {item["filename"]: item["data"]["parameter_signature"]["value"] for item in parameters._read_parameter_notebooks(str(self.presets))}
        self.assertEqual(read, {"own.json": own, "more.json": more})
        self.assertEqual(mcp_tools.plans(recipe_store._list_recipes(str(self.cards))), {"night.json": [("more.json", "Night 2")]})

    def test_a_presets_own_page_finds_them_too(self):
        self._picture("one.png", noise(9, steps=30))
        answer = asyncio.run(parameters.api_get_parameter_gallery(mock.Mock(query={"filename": "more.json"})))
        self.assertEqual([image["filename"] for image in json.loads(answer.text)["images"]], ["one.png"])

    def test_what_todays_rule_kept_is_not_worked_out_again(self):
        kept = {"algorithm": _parameter_signature({})["algorithm"], "value": "a" * 64}
        self._put(self.cards / "night.json", {"name": "Night", "workflow": noise(1), "parameter_signature": kept})
        self.assertEqual(self._card()["parameter_signature"], kept)
        self._put(self.cards / "night.json", {"name": "Night", "parameter_signature": EARLIER})  # no workflow to read
        self.assertEqual(recipe_store._list_recipes(str(self.cards))[0]["data"]["parameter_signature"], EARLIER)


if __name__ == "__main__":
    unittest.main()
