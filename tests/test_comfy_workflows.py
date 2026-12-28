"""The workflows ComfyUI keeps itself, as the Workflows page lists them (api/comfy_workflows.py): made here in a
temporary folder. No ComfyUI, no page."""
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import comfy_workflows, recipe_store  # noqa: E402
from api.recipe_constants import MAX_HISTORY_VERSIONS  # noqa: E402

NAMES = {"KSampler": ["seed", "control_after_generate", "steps", "cfg", "sampler_name", "scheduler", "denoise"],
         "CheckpointLoaderSimple": ["ckpt_name"], "LoraLoader": ["lora_name", "strength_model", "strength_clip"], "SaveImage": ["filename_prefix"]}


def node(number, kind, values, inputs=(), outputs=(), pos=(0, 0), size=(200, 100)):
    return {"id": number, "type": kind, "widgets_values": values, "mode": 0, "pos": pos, "size": size,
            "inputs": [{"name": name, "type": of, "link": link} for name, of, link in inputs], "outputs": [{"name": of, "type": of, "links": links} for of, links in outputs]}


def picture(steps=28):
    return {"nodes": [
        node(1, "CheckpointLoaderSimple", ["Anima\\one.safetensors"], (), [("MODEL", [1]), ("CLIP", []), ("VAE", [4])], [0, 0], [200, 100]),
        node(2, "LoraLoader", ["style.safetensors", 0.8, 0.8], [("model", "MODEL", 1)], [("MODEL", [2])], [300, 0], [200, 100]),
        node(3, "KSampler", [1, "fixed", steps, 5, "euler", "normal", 1], [("model", "MODEL", 2)], [("LATENT", [3])], {"0": 600, "1": 0}, {"0": 200, "1": 400}),
        node(4, "VAEDecode", [], [("samples", "LATENT", 3), ("vae", "VAE", 4)], [("IMAGE", [5])], [900, 0], [100, 50]),
        node(5, "SaveImage", ["x"], [("images", "IMAGE", 5)], (), [1100, 0], [100, 50]),
    ], "links": [[1, 1, 0, 2, 0, "MODEL"], [2, 2, 0, 3, 0, "MODEL"], [3, 3, 0, 4, 0, "LATENT"], [4, 1, 2, 4, 1, "VAE"], [5, 4, 0, 5, 0, "IMAGE"]]}


class ComfyWorkflows(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.folder = self.temp.name
        comfy_workflows._seen.clear()

    def put(self, path, content, when):
        full = os.path.join(self.folder, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w", encoding="utf-8") as target:
            target.write(content if isinstance(content, str) else json.dumps(content))
        os.utime(full, (when, when))
        return full

    def rows(self):
        return comfy_workflows.listing(self.folder, lambda kind: NAMES.get(kind, []))["workflows"]

    def test_newest_first_with_what_tells_them_apart(self):
        self.put("old.json", picture(12), 1000)
        self.put("人像/两遍.json", picture(), 2000)
        first, second = self.rows()
        self.assertEqual((first["path"], first["name"], first["folder"], first["modified"]), ("人像/两遍.json", "两遍", "人像", 2000))
        self.assertEqual((first["nodes"], first["media"], first["model"], first["steps"], first["loras"]), (5, "picture", "Anima\\one.safetensors", 28, 1))
        self.assertEqual((second["name"], second["folder"], second["steps"]), ("old", "", 12))

    def test_sketch_stands_as_the_canvas_does(self):
        self.put("one.json", picture(), 1000)
        drawn = self.rows()[0]["sketch"]
        self.assertEqual(drawn["size"], [100.0, 33.3], "1200 by 400, by its longer side")
        self.assertEqual(drawn["boxes"][0], [50.0, 0.0, 16.7, 33.3], "the largest first; a pos and size saved as an object count too")
        self.assertEqual(len(drawn["boxes"]), 5)
        self.assertIsNone(comfy_workflows.sketch([{"pos": ["a", 0], "size": [1, 1]}, {"pos": [0, float("nan")], "size": [1, 1]}, {}]))

    def test_what_is_no_workflow_of_the_user_is_left_out(self):
        for path in (".index.json", ".hidden/x.json", "subgraphs/part.json", "notes.txt"):
            self.put(path, picture(), 1000)
        self.put("mine/subgraphs/kept.json", picture(), 1000)
        self.assertEqual([row["path"] for row in self.rows()], ["mine/subgraphs/kept.json"])

    def test_a_file_that_cannot_be_read_does_not_empty_the_list(self):
        self.put("broken.json", '{"nodes": [', 3000)
        self.put("deep.json", "[" * 200000, 2500)
        self.put("list.json", [1, 2], 2000)
        self.put("odd.json", {"nodes": [{"id": 1, "type": "KSampler", "inputs": 5, "pos": "x"}], "links": 7}, 1500)
        self.put("good.json", picture(), 1000)
        rows = self.rows()
        self.assertEqual([row["name"] for row in rows], ["broken", "deep", "list", "odd", "good"])
        self.assertEqual(["nodes" in row for row in rows], [False, False, False, True, True])

    def test_read_once_until_the_file_changes(self):
        self.put("one.json", picture(), 1000)
        self.rows()
        with mock.patch.object(comfy_workflows, "read_workflow", side_effect=AssertionError("read again")):
            self.assertEqual(self.rows()[0]["steps"], 28)
        self.put("one.json", picture(30), 2000)
        self.assertEqual(self.rows()[0]["steps"], 30)
        os.remove(os.path.join(self.folder, "one.json"))
        self.assertEqual((self.rows(), comfy_workflows._seen), ([], {}), "a file gone is forgotten")

    def test_only_the_newest_are_looked_into(self):
        for number in range(5):
            self.put(f"{number}.json", picture(), 1000 + number)
        with mock.patch.object(comfy_workflows, "MAX_READ", 2):
            self.assertEqual([("nodes" in row, row["name"]) for row in self.rows()], [(True, "4"), (True, "3"), (False, "2"), (False, "1"), (False, "0")])

    def test_a_page_is_the_file_and_what_finds_its_pictures(self):
        self.put("人像/两遍.json", picture(), 2000)
        page = comfy_workflows.page(self.folder, "人像/两遍.json")
        self.assertEqual((page["workflow"], page["timestamp"]), (picture(), 2000 * 1000))
        self.assertEqual(self.rows()[0]["signature"], page["parameter_signature"]["value"], "the list tells it from another of the same name")
        self.assertRegex(page["node_signature"], "^[0-9a-f]{64}$")
        self.put("other.json", picture(12), 2000)
        other = comfy_workflows.page(self.folder, "other.json")
        self.assertEqual(other["node_signature"], page["node_signature"], "the same nodes, other values")
        self.assertNotEqual(other["parameter_signature"]["value"], page["parameter_signature"]["value"])

    def test_a_page_is_only_of_the_list(self):
        self.put("mine/one.json", picture(), 1000)
        self.put("mine/.hidden.json", picture(), 1000)
        self.put("mine/notes.txt", "{}", 1000)
        self.put("list.json", [1, 2], 1000)
        self.put("broken.json", "{", 1000)
        with tempfile.TemporaryDirectory() as outside:
            with open(os.path.join(outside, "secret.json"), "w", encoding="utf-8") as target:
                json.dump(picture(), target)
            for path in ("", "../secret.json", f"../{os.path.basename(outside)}/secret.json", os.path.join(outside, "secret.json"), "mine/.hidden.json", "mine/notes.txt", "mine/../../x.json"):
                with self.subTest(path), self.assertRaises(ValueError):
                    comfy_workflows.page(self.folder, path)
        with self.assertRaises(FileNotFoundError):
            comfy_workflows.page(self.folder, "mine/gone.json")
        self.assertEqual([comfy_workflows.page(self.folder, name) for name in ("list.json", "broken.json")], [None, None])

    def test_a_card_changed_since_is_known_for_the_file_it_began_as(self):
        self.put("人像/两遍 (2).json", picture(), 1000)
        with tempfile.TemporaryDirectory() as cards:
            def card(filename, name, steps):
                return recipe_store._write_recipe(cards, filename, {"name": name, "workflow": picture(steps), "timestamp": 1})

            card("changed.json", " 两遍 ", 28)
            for steps in (40, 41):
                recipe_store._archive_recipe(cards, "changed.json", recipe_store._read_recipe(os.path.join(cards, "changed.json")), {"kind": "edit"})
                card("changed.json", " 两遍 ", steps)
            card("never.json", "两遍", 28)
            card("other.json", "别的", 28)
            recipe_store._archive_recipe(cards, "other.json", recipe_store._read_recipe(os.path.join(cards, "other.json")), {"kind": "edit"})

            def noted():
                recipes = comfy_workflows.note_copies(self.folder, cards, recipe_store._list_recipes(cards))
                return {recipe["filename"]: recipe["data"].get("earlier_signatures") for recipe in recipes}

            found = noted()
            self.assertIn(self.rows()[0]["signature"], found["changed.json"])
            self.assertEqual((len(found["changed.json"]), found["never.json"], found["other.json"]), (2, None, None), "only those named like one of ComfyUI's")
            with mock.patch.object(recipe_store, "_read_recipe", side_effect=AssertionError("read again")):
                self.assertEqual(recipe_store._kept_signatures(cards, "changed.json"), found["changed.json"])
            with open(os.path.join(recipe_store._history_dir(cards, "changed.json"), "version_1_broken.json"), "w", encoding="utf-8") as broken:
                broken.write("[1")
            self.assertEqual(noted(), found, "one that cannot be read is passed over")
            self.assertNotIn("earlier_signatures", recipe_store._list_recipes(cards)[0]["data"], "never written to a card")

            own = {**picture(28), "id": "0a1b"}
            recipe_store._write_recipe(cards, "never.json", {"name": "两遍", "workflow": own, "timestamp": 1})
            ids = {recipe["filename"]: recipe["data"].get("workflow_id")
                   for recipe in comfy_workflows.note_copies(self.folder, cards, recipe_store._list_recipes(cards))}
            self.assertEqual(ids, {"changed.json": None, "never.json": "0a1b", "other.json": None})
            self.assertEqual([comfy_workflows.facts(flow)["id"] for flow in (own, {**own, "id": 7}, picture(28))], ["0a1b", "", ""])
            self.assertEqual(comfy_workflows.note_copies(None, cards, []), [])

    def test_the_first_version_of_a_card_is_never_dropped(self):
        with tempfile.TemporaryDirectory() as cards:
            for steps in range(MAX_HISTORY_VERSIONS + 5):
                recipe_store._archive_recipe(cards, "one.json", {"name": "one", "workflow": picture(steps)}, {"kind": "edit"})
                time.sleep(0.002)  # kept in the order of their files' times
            history = recipe_store._history_dir(cards, "one.json")
            kept = sorted(recipe_store._read_recipe(os.path.join(history, name))["workflow"]["nodes"][2]["widgets_values"][2] for name in os.listdir(history))
        self.assertEqual(kept, [0, *range(6, MAX_HISTORY_VERSIONS + 5)])

    def test_nothing_kept_yet(self):
        for folder in (None, os.path.join(self.folder, "none")):
            self.assertEqual(comfy_workflows.listing(folder), {"total": 0, "workflows": []})
        self.assertFalse(os.path.exists(os.path.join(self.folder, "none")), "looking makes no folder")


if __name__ == "__main__":
    unittest.main()
