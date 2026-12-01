"""Exercise the batched prompt list and the old list/detail contracts."""
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]
from api import material_store, materials


class PromptBatchTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)
        patcher = patch.object(materials, "get_materials_dir", return_value=str(self.directory))
        patcher.start()
        self.addCleanup(patcher.stop)

    def record(self, filename, data):
        body = {"name": filename, "timestamp": 1, **data}
        (self.directory / filename).write_text(json.dumps(body), encoding="utf-8")

    async def batch(self, **query):
        response = await materials.api_get_materials(SimpleNamespace(query={"category": "prompts", **query}))
        self.assertEqual(response.status, 200, response.body)
        return json.loads(response.body)

    async def test_one_request_has_full_text_for_over_one_hundred_cards(self):
        for i in range(121):
            self.record(f"{i:03}.json", {"kind": "prompt_plan", "tags": ["Story"], "plan": {
                "version": 2, "positive": f"正向 第{i}格", "negative": "不要模糊", "parts": [],
            }})
        old = await self.batch()
        new = await self.batch(prompt_texts="1")
        self.assertEqual(new["total"], 121)
        self.assertIsNone(new["next_prompt_offset"])
        self.assertEqual(len(new["materials"]), 121)
        for previous, current in zip(old["materials"], new["materials"], strict=True):
            self.assertNotIn("positive", previous)
            self.assertEqual({k: v for k, v in current.items() if k not in ("positive", "negative")}, previous)
            number = int(current["filename"].split(".")[0])
            self.assertEqual((current["positive"], current["negative"]), (f"正向 第{number}格", "不要模糊"))
        detail = await materials.api_get_material_full(SimpleNamespace(query={"filename": "100.json", "include_workflow": "0"}))
        self.assertEqual(json.loads(detail.body)["data"]["plan"]["positive"], "正向 第100格")

    async def test_body_budget_keeps_cards_intact_and_reads_next_offset(self):
        self.record("old-note.json", {"kind": "prompt_text", "timestamp": 3, "note": {"promptEn": "legacy words"}})
        self.record("old-plan.json", {"kind": "prompt_plan", "timestamp": 2, "plan": {
            "version": 1, "positive": "rest", "negative": "", "parts": [
                {"category": "subject", "role": "positive", "name": "A", "positive": "first", "negative": "", "enabled": True}],
        }})
        self.record("snapshot.json", {"kind": "image_node_selection", "timestamp": 1,
                    "selection": {"scope": "nodes", "node_ids": [1]}, "workflow": {
                        "nodes": [{"id": 1, "type": "CLIPTextEncode", "title": "Positive", "widgets_values": ["sunrise"]}],
                        "links": [],
                    }})
        with patch.object(material_store, "_PROMPT_BATCH_BYTES", 1):
            pages = []
            offset = 0
            while offset is not None:
                page = await self.batch(prompt_texts="1", prompt_offset=str(offset))
                pages.extend(page["materials"])
                offset = page["next_prompt_offset"]
        self.assertEqual([item["positive"] for item in pages], ["legacy words", "first\nrest", "sunrise"])
        self.assertTrue(all(item["negative"] == "" for item in pages))
