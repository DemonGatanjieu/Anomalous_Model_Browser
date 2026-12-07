"""Saved graph context, shared with the canvas fixture, and strictly named compatible writes."""
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from api.node_context import combo_node_contexts, compatible_node_types, extract_named_values, workflow_node_contexts
from api.notebooks import _combo_nodes


class NodeContextTests(unittest.TestCase):
    def setUp(self):
        self.graph = json.loads((ROOT / "tests/fixtures/node_context.json").read_text())

    def test_stages_model_chain_and_prompts(self):
        ctx = workflow_node_contexts(self.graph)
        self.assertEqual([(ctx[k]["stage"], ctx[k]["stageIndex"]) for k in ("7", "9", "10")],
                         [("base", 1), ("upscale", 2), ("continue", 3)])
        self.assertEqual(ctx["4"]["stageKinds"], ["base", "upscale"])
        self.assertEqual((ctx["4"]["stage"], ctx["4"]["promptRole"], ctx["5"]["promptRole"]), ("shared", "positive", "negative"))
        self.assertEqual(ctx["4"]["model"], r"Anima\portrait.safetensors")
        self.assertEqual(ctx["9"]["loras"], ["SDXL/portrait_lightning-v1.safetensors"])
        self.assertTrue(ctx["9"]["fastLora"])
        self.assertEqual(ctx["11"]["stage"], "")
        self.assertIsNone(ctx["11"]["fastLora"])
        self.assertEqual(ctx["12"]["promptRole"], "")

    def test_single_stage_and_false_acceleration(self):
        self.graph["nodes"] = self.graph["nodes"][:7]
        power = self.graph["nodes"][1]
        for mode in (2, 4):
            power["mode"] = mode
            ctx = workflow_node_contexts(self.graph)["7"]
            self.assertEqual(ctx["stage"], "base")
            self.assertNotIn("stageIndex", ctx)
            self.assertEqual(ctx["loras"], [])
            self.assertIs(ctx["fastLora"], False)
        power["mode"] = 0
        for path, expected in [("turbo/hyperreal.safetensors", False), ("portrait_DMD2-v1.safetensors", True)]:
            power["widgets_values"][0]["lora"] = path
            self.assertIs(workflow_node_contexts(self.graph)["7"]["fastLora"], expected)

    def test_empty_split_and_disabled_sampler_forward_only_the_latent(self):
        self.graph["nodes"][8]["widgets_values"] = ["enable", 9, "fixed", 8, 4, "euler", "normal", 8, 12, "disable"]
        ctx = workflow_node_contexts(self.graph)
        self.assertEqual((ctx["9"]["stage"], ctx["10"]["stageIndex"], ctx["10"]["stage"]), ("", 2, "upscale"))
        self.assertEqual(ctx["4"]["stage"], "base")

    def test_combo_slots_and_legacy(self):
        combo = {"kind": "nodes", "values": {"m": "new.gguf", "l": "lightx2v.safetensors"}, "structure": {
            "nodes": [{"key": "a", "type": "UNETLoader", "widgets": [["unet_name", "old.gguf"]]},
                      {"key": "b", "type": "Power Lora Loader (rgthree)", "rows": [{"lora": "old.pt", "on": True}]},
                      {"key": "c", "type": "KSamplerAdvanced", "widgets": [["steps", 8], ["start_at_step", 2]]}],
            "slots": [{"id": "m", "node": "a", "widget": "unet_name"}, {"id": "l", "node": "b", "widget": "lora_1", "field": "lora"}],
            "links": [{"from": "a", "to": "b", "toName": "model"}, {"from": "b", "to": "c", "toName": "model"}]}}
        ctx = combo_node_contexts(combo)["c"]
        self.assertEqual((ctx["model"], ctx["loras"], ctx["fastLora"]), ("new.gguf", ["lightx2v.safetensors"], True))
        self.assertEqual(_combo_nodes(combo, "KSampler", True)[0]["named_values"], {"steps": 8})
        plain = {"promptEn": "lake", "mainModel": {"filename": "m.gguf", "subfolder": "a"},
                 "loras": [{"filename": "lcm.pt"}]}
        ctx = _combo_nodes(plain, "CLIPTextEncode")[0]["context"]
        self.assertEqual((ctx["stage"], ctx["model"], ctx["fastLora"], ctx["promptRole"]), ("", "a/m.gguf", True, "positive"))

    def test_exact_layouts_and_whitelist(self):
        for kind, prefix, suffix in [("KSampler", [7], [0.5]), ("KSamplerAdvanced", ["enable", 7], [0, 30, "disable"])]:
            for control in ([], ["randomize"]):
                values = prefix + control + [30, 4.5, "euler", "normal"] + suffix
                self.assertEqual(extract_named_values(kind, values), dict(steps=30, cfg=4.5, sampler_name="euler", scheduler="normal"))
                self.assertEqual(extract_named_values(kind, values + [None, None]), {})
            truncated = prefix + ["fixed", 30, 4.5, "euler", "normal"] + suffix[:-1]
            self.assertEqual(extract_named_values(kind, truncated), {})
            self.assertEqual(extract_named_values(kind, {"steps": True, "cfg": "5", "seed": 5}), {})
        for kind, values in [("LoraLoader", ["l.pt", .5, 1]), ("LoraLoaderModelOnly", ["l.pt", .5])]:
            self.assertEqual(extract_named_values(kind, values), {"lora_name": "l.pt", "strength_model": .5})
        self.assertNotIn("CheckpointLoaderSimple", compatible_node_types("UNETLoader"))
        self.assertEqual(extract_named_values("UNETLoader", ["a.gguf", "fp8_e4m3fn"]), {})
