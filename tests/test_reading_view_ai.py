"""A reading view an AI writes (api/reading_view_ai.py) and what it reads first (api/reading_view_material.py,
through read_guide): saved at once over a draft or an AI's view, the one before kept for going back; set
beside a view the user saved, never over it, until they take it or drop it; markup and wrong fields refused
with nothing written; a card edit and the user's own save keeping what waits; the route's decisions; the
show_panel block; the AI's material with the node ids, widget names and sampler ids the blocks take.
No MCP tool is added for any of it."""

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

from api import ai_panels, mcp_fit, mcp_guide, reading_view, reading_view_ai, reading_view_material, recipe_schema  # noqa: E402
from api.mcp_tools import ToolError  # noqa: E402

NAMES = {
    "CheckpointLoaderSimple": ["ckpt_name"], "CLIPTextEncode": ["text"], "EmptyLatentImage": ["width", "height", "batch_size"],
    "KSampler": ["seed", "control_after_generate", "steps", "cfg", "sampler_name", "scheduler", "denoise"],
    "LoraLoader": ["lora_name", "strength_model", "strength_clip"], "SaveImage": ["filename_prefix"], "Note": ["text"],
}


def names(node_type):
    return NAMES.get(node_type, [])


def workflow():
    port = lambda name, kind, link: {"name": name, "type": kind, "link": link}
    return {
        "nodes": [
            {"id": 4, "type": "CheckpointLoaderSimple", "widgets_values": ["sdxl/base.safetensors"], "inputs": [],
             "outputs": [{"name": "MODEL", "type": "MODEL", "links": [1]}, {"name": "CLIP", "type": "CLIP", "links": [2, 3]}]},
            {"id": 10, "type": "LoraLoader", "widgets_values": ["ink.safetensors", 0.8, 0.8],
             "inputs": [port("model", "MODEL", 1), port("clip", "CLIP", None)], "outputs": [{"name": "MODEL", "type": "MODEL", "links": [4]}]},
            {"id": 6, "type": "CLIPTextEncode", "title": "Positive", "widgets_values": ["a fox in the snow, ink"], "inputs": [port("clip", "CLIP", 2)],
             "outputs": [{"name": "CONDITIONING", "type": "CONDITIONING", "links": [5]}]},
            {"id": 7, "type": "CLIPTextEncode", "widgets_values": ["blurry"], "inputs": [port("clip", "CLIP", 3)],
             "outputs": [{"name": "CONDITIONING", "type": "CONDITIONING", "links": [6]}]},
            {"id": 5, "type": "EmptyLatentImage", "widgets_values": [1024, 1024, 1], "inputs": [], "outputs": [{"name": "LATENT", "type": "LATENT", "links": [7]}]},
            {"id": 3, "type": "KSampler", "widgets_values": [42, "fixed", 28, 6, "euler", "normal", 1],
             "inputs": [port("model", "MODEL", 4), port("positive", "CONDITIONING", 5), port("negative", "CONDITIONING", 6), port("latent_image", "LATENT", 7)],
             "outputs": [{"name": "LATENT", "type": "LATENT", "links": []}]},
            {"id": 12, "type": "Note", "widgets_values": ["Keep cfg low for ink."], "inputs": [], "outputs": []},
        ],
        "links": [[1, 4, 0, 10, 0, "MODEL"], [2, 4, 1, 6, 0, "CLIP"], [3, 4, 1, 7, 0, "CLIP"], [4, 10, 0, 3, 0, "MODEL"],
                  [5, 6, 0, 3, 1, "CONDITIONING"], [6, 7, 0, 3, 2, "CONDITIONING"], [7, 5, 0, 3, 3, "LATENT"]],
        "groups": [],
    }


def page(title="Ink fox"):
    return {"version": 1, "blocks": [
        {"type": "idea", "title": title, "text": "A fox in ink: one pass on a base model with an ink LoRA."},
        {"type": "flow", "title": "", "steps": [{"title": "Draw the picture", "text": "28 steps", "stage": "3"}]},
        {"type": "models", "title": "", "items": [{"node": "10", "value": "ink.safetensors", "why": "Brush strokes."}]},
        {"type": "params", "title": "", "items": [{"node": "3", "widget": "cfg", "note": "4-7; lower keeps the ink loose."}]},
    ]}


def payload(**extra):
    return {"name": "Ink fox", "tags": ["ink"], "notes": "From a sketch.", "params": {}, "workflow": workflow(), "workflow_scope": "complete",
            "thumbnail": None, "source_image": None, "presentation": {"save_model_preview_snapshots": False}, **extra}


class Request(dict):
    def __init__(self, body):
        super().__init__()
        self.body = body

    async def json(self):
        return self.body


class ReadingViewAiTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.path = Path(self.dir.name, "ink.json")
        self.save(recipe_schema._normalise_recipe(payload()))
        self.log = []
        for patcher in (mock.patch.object(reading_view_ai, "get_recipes_dir", return_value=self.dir.name),
                        mock.patch.object(reading_view_ai.activity_log, "add_entry", side_effect=lambda *a, **k: self.log.append(a[1])),
                        mock.patch.object(reading_view_material.workflow_route, "widget_names", side_effect=names)):
            patcher.start()
            self.addCleanup(patcher.stop)

    def save(self, recipe):
        self.path.write_text(json.dumps(recipe, ensure_ascii=False), encoding="utf-8")

    def stored(self):
        return json.loads(self.path.read_text(encoding="utf-8"))

    def users_page(self):
        reading_view.set_reading_view(self.dir.name, "ink.json", page("Mine"))

    def test_over_a_draft_it_is_saved_and_undone_back_to_the_draft(self):
        self.assertEqual(reading_view_ai.offer("ink.json", page()), "saved")
        recipe = self.stored()
        self.assertEqual(recipe["reading_view"]["blocks"][0]["title"], "Ink fox")
        self.assertEqual(reading_view_ai.page_state(recipe), {"by_ai": True, "previous": True, "proposal": None})
        self.assertEqual(self.log, ["recipe_reading_ai"])
        # Written again by an AI: going back still goes to what was there before any AI.
        reading_view_ai.offer("ink.json", page("Second try"))
        state = reading_view_ai.decide("ink.json", "undo")
        self.assertIsNone(state["reading_view"])
        self.assertNotIn("reading_view", self.stored())
        self.assertNotIn(reading_view.AI_KEY, self.stored())
        with self.assertRaises(ValueError):
            reading_view_ai.decide("ink.json", "undo")

    def test_over_the_users_page_it_waits_until_they_decide(self):
        self.users_page()
        mine = self.stored()["reading_view"]
        self.assertEqual(reading_view_ai.offer("ink.json", page()), "waiting")
        recipe = self.stored()
        self.assertEqual(recipe["reading_view"], mine, "the user's page is not touched")
        self.assertEqual(reading_view_ai.page_state(recipe)["proposal"]["view"]["blocks"][0]["title"], "Ink fox")
        self.assertEqual(self.log, ["recipe_reading_ai_wait"])
        state = reading_view_ai.decide("ink.json", "accept")
        self.assertEqual(state["reading_view"]["blocks"][0]["title"], "Ink fox")
        self.assertEqual(state["reading_view_ai"], {"by_ai": True, "previous": True, "proposal": None})
        back = reading_view_ai.decide("ink.json", "undo")
        self.assertEqual(back["reading_view"], mine, "going back gives the user's page again")
        self.assertFalse(back["reading_view_ai"]["by_ai"])

    def test_the_user_can_drop_what_waits(self):
        self.users_page()
        reading_view_ai.offer("ink.json", page())
        reading_view_ai.decide("ink.json", "drop")
        self.assertEqual(self.stored()["reading_view"]["blocks"][0]["title"], "Mine")
        self.assertNotIn(reading_view.AI_KEY, self.stored())
        for action in ("drop", "accept", "rewrite"):
            with self.assertRaises(ValueError):
                reading_view_ai.decide("ink.json", action)

    def test_markup_scripts_and_wrong_fields_write_nothing(self):
        before = self.path.read_text(encoding="utf-8")
        bad = [
            {"version": 1, "blocks": [{"type": "idea", "title": "<script>alert(1)</script>", "text": ""}]},
            {"version": 1, "blocks": [{"type": "idea", "title": "x", "text": "<img src=x onerror=alert(1)>"}]},
            {"version": 1, "blocks": [{"type": "idea", "title": "x", "text": "javascript:alert(1)"}]},
            {"version": 1, "blocks": [{"type": "html", "html": "<b>hi</b>"}]},
            {"version": 1, "blocks": [{"type": "idea", "title": "x", "text": "y", "style": "color:red"}]},
            {"version": 1, "blocks": [{"type": "params", "title": "", "items": [{"node": "3", "widget": "cfg", "note": ""}] * 7}]},
            {"version": 1, "blocks": []},
        ]
        for value in bad:
            with self.assertRaises(reading_view_ai.ReadingError, msg=json.dumps(value)[:120]):
                reading_view_ai.offer("ink.json", value)
        self.assertEqual(self.path.read_text(encoding="utf-8"), before)
        self.assertEqual(self.log, [])

    def test_the_users_own_save_keeps_what_waits_and_a_card_edit_keeps_it_all(self):
        self.users_page()
        reading_view_ai.offer("ink.json", page())
        reading_view.set_reading_view(self.dir.name, "ink.json", page("Mine again"))
        self.assertEqual(reading_view_ai.page_state(self.stored())["proposal"]["view"]["blocks"][0]["title"], "Ink fox")
        reading_view_ai.decide("ink.json", "accept")
        existing = self.stored()
        kept = recipe_schema._updated_recipe(payload(name="Ink fox 2"), existing)
        self.assertEqual(kept[reading_view.AI_KEY], existing[reading_view.AI_KEY], "a card edit keeps the AI's part")
        changed = recipe_schema._updated_recipe(payload(reading_view=page("Edited by hand")), existing)
        self.assertNotIn(reading_view.AI_KEY, changed, "a page changed by hand is the user's")

    def test_the_route_saves_and_decides(self):
        def post(body):
            with mock.patch.object(reading_view_ai, "may_change", return_value=True):
                response = asyncio.run(reading_view_ai.api_set_reading_view(Request(body)))
            return response.status, json.loads(response.body)

        self.assertEqual(post({"filename": "ink.json", "reading_view": page("Mine")})[0], 200)
        reading_view_ai.offer("ink.json", page())
        status, data = post({"filename": "ink.json", "ai": "accept"})
        self.assertEqual((status, data["reading_view"]["blocks"][0]["title"], data["reading_view_ai"]["by_ai"]), (200, "Ink fox", True))
        self.assertEqual(post({"filename": "ink.json", "ai": "accept"})[0], 400, "nothing waits any more")
        self.assertEqual(post({"filename": "../ink.json", "ai": "undo"})[0], 400)
        self.assertEqual(post({"filename": "missing.json", "ai": "undo"})[0], 404)
        with mock.patch.object(reading_view_ai, "may_change", return_value=False):
            self.assertEqual(asyncio.run(reading_view_ai.api_set_reading_view(Request({"filename": "ink.json", "ai": "undo"}))).status, 403)

    def test_show_panels_block_is_saved_once_checked(self):
        blocks = [{"type": "text", "text": "Here is its page."}, {"type": "reading_view", "workflow": "Ink fox", "view": page()}]
        shown = reading_view_ai.take_blocks(blocks)
        self.assertEqual(shown[1], {"type": "reading_view", "workflow": "Ink fox", "filename": "ink.json", "outcome": "saved"})
        self.assertEqual(ai_panels.clean_blocks(shown)[1], {"type": "reading_view", "workflow": "Ink fox", "filename": "ink.json", "outcome": "saved"})
        before = self.path.read_text(encoding="utf-8")
        for wrong in ([{"type": "reading_view", "workflow": "Ink fox", "view": page()}] * 2,
                      [{"type": "heading"}, {"type": "reading_view", "workflow": "Ink fox", "view": page("Not saved")}],
                      [{"type": "reading_view", "workflow": "Nobody", "view": page()}],
                      [{"type": "reading_view", "workflow": "Ink fox", "view": page(), "outcome": "saved"}]):
            with self.assertRaises((reading_view_ai.ReadingError, ai_panels.PanelError)):
                reading_view_ai.take_blocks(wrong)
        self.assertEqual(self.path.read_text(encoding="utf-8"), before, "a refused panel saves nothing")
        with self.assertRaises(reading_view_ai.ReadingError):
            reading_view_ai.take_blocks(blocks, update=True)
        with self.assertRaises(reading_view_ai.ReadingError):
            ai_panels.clean_blocks([{"type": "reading_view", "workflow": "Ink fox", "filename": "ink.json", "outcome": "done"}])

    def test_the_ai_reads_the_workflow_first(self):
        with mock.patch.object(reading_view_ai, "_list_recipes", side_effect=lambda _dir, with_workflow: [
                {"filename": "ink.json", "data": self.stored()}]):
            text = reading_view_material.material("Ink fox", names)
            for words in ("Workflow: Ink fox", "Its notes: From a sketch.", "#3 base", "LoRAs ink 0.8", "node 10 · ink.safetensors",
                          "node 3 KSampler: seed=42; steps=28; cfg=6", "node 6 CLIPTextEncode \"Positive\": text=a fox in the snow, ink",
                          "Keep cfg low for ink.", "none saved"):
                self.assertIn(words, text)
            self.assertNotIn("control_after_generate", text)
            self.users_page()
            self.assertIn("the user saved it; yours waits beside it", reading_view_material.material("Ink fox", names))
            answer = mcp_guide.read_guide(topic="reading_view", workflow="Ink fox")
            self.assertEqual((answer["topic"], answer["workflow"]), ("reading_view", "Ink fox"))
            self.assertLessEqual(mcp_fit.size(answer), mcp_fit.BUDGET)
            with self.assertRaises(ToolError):
                mcp_guide.read_guide(topic="reading_view", workflow="Nobody")
            with self.assertRaises(ToolError):
                mcp_guide.read_guide(topic="panel", workflow="Ink fox")
        guide = mcp_guide.read_guide(topic="reading_view")
        self.assertIn("4-6 values", guide["text"] + guide.get("more", ""))
        self.assertIn("reading_view", [item["topic"] for item in mcp_guide.read_guide()["topics"]])


if __name__ == "__main__":
    unittest.main()
