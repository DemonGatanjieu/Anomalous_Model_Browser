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

    def test_switch_side_and_split_model_wire(self):
        """Same graph as tests/workflow_parse.mjs section 5: a ComfyUI Switch set to a known side is followed;
        set from elsewhere, the one loader above is the model and no LoRA is claimed."""
        def graph(on, wired=False):
            switch = [{"name": "on_false", "type": "MODEL", "link": 2}, {"name": "on_true", "type": "MODEL", "link": 3}]
            if wired:
                switch.append({"name": "switch", "link": 4, "widget": {"name": "switch"}})
            return {"nodes": [
                {"id": 1, "type": "UNETLoader", "widgets_values": ["qwen/image.safetensors", "default"], "outputs": [{"type": "MODEL"}], "inputs": []},
                {"id": 2, "type": "LoraLoaderModelOnly", "widgets_values": ["qwen/lightning-8step.safetensors", 1],
                 "inputs": [{"name": "model", "type": "MODEL", "link": 1}]},
                {"id": 3, "type": "ComfySwitchNode", "widgets_values": [on], "inputs": switch},
                {"id": 4, "type": "EmptyLatentImage", "widgets_values": [1328, 1328, 1], "inputs": []},
                {"id": 5, "type": "KSampler", "widgets_values": [1, "fixed", 20, 2.5, "euler", "simple", 1],
                 "inputs": [{"name": "model", "type": "MODEL", "link": 5}, {"name": "latent_image", "type": "LATENT", "link": 6}]},
                {"id": 6, "type": "SimpleMath+", "widgets_values": ["a"], "inputs": []},
            ], "links": [[1, 1, 0, 2, 0, "MODEL"], [2, 1, 0, 3, 0, "MODEL"], [3, 2, 0, 3, 1, "MODEL"], [4, 6, 0, 3, 2, "BOOLEAN"],
                         [5, 3, 0, 5, 0, "MODEL"], [6, 4, 0, 5, 1, "LATENT"]]}
        facts = lambda g: (lambda c: (c["model"], c["loras"], c["fastLora"]))(workflow_node_contexts(g)["5"])
        self.assertEqual(facts(graph(True)), ("qwen/image.safetensors", ["qwen/lightning-8step.safetensors"], True))
        self.assertEqual(facts(graph(False)), ("qwen/image.safetensors", [], False))
        self.assertEqual(facts(graph(True, wired=True)), ("qwen/image.safetensors", [], False))
        chained = graph(False, wired=True)  # set by a Primitive whose own value comes from another Primitive
        chained["nodes"][-1] = {"id": 6, "type": "PrimitiveBoolean", "widgets_values": [False],
                               "inputs": [{"name": "value", "link": 7, "widget": {"name": "value"}}]}
        chained["nodes"].append({"id": 7, "type": "PrimitiveBoolean", "widgets_values": [True], "inputs": []})
        chained["links"].append([7, 7, 0, 6, 0, "BOOLEAN"])
        self.assertEqual(facts(chained), ("qwen/image.safetensors", ["qwen/lightning-8step.safetensors"], True))
        rerouted = graph(False, wired=True)  # set by a Primitive through a reroute
        rerouted["nodes"][-1] = {"id": 6, "type": "Reroute", "inputs": [{"name": "", "type": "*", "link": 7}]}
        rerouted["nodes"].append({"id": 7, "type": "PrimitiveBoolean", "widgets_values": [True], "inputs": []})
        rerouted["links"].append([7, 7, 0, 6, 0, "BOOLEAN"])
        self.assertEqual(facts(rerouted), ("qwen/image.safetensors", ["qwen/lightning-8step.safetensors"], True))

    def test_a_reroute_is_no_loader_and_a_switch_reads_through_one(self):
        reroute = {"nodes": [
            {"id": 1, "type": "UNETLoader", "widgets_values": ["hidream/e1.safetensors", "default"], "outputs": [{"type": "MODEL"}], "inputs": []},
            {"id": 2, "type": "Reroute", "outputs": [{"type": "MODEL"}], "inputs": [{"name": "", "type": "*", "link": 1}]},
            {"id": 3, "type": "KSampler", "widgets_values": [1, "fixed", 20, 5, "euler", "simple", 1],
             "inputs": [{"name": "model", "type": "MODEL", "link": 2}, {"name": "latent_image", "type": "LATENT", "link": 3}]},
            {"id": 4, "type": "EmptyLatentImage", "widgets_values": [512, 512, 1], "inputs": []},
        ], "links": [[1, 1, 0, 2, 0, "MODEL"], [2, 2, 0, 3, 0, "MODEL"], [3, 4, 0, 3, 1, "LATENT"]]}
        self.assertEqual(workflow_node_contexts(reroute)["3"]["model"], "hidream/e1.safetensors")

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
