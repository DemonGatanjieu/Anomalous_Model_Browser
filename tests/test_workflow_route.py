"""A saved workflow's route in one line for the AI (api/workflow_route.py), read from the serialized graph
with stand-in widget names, and its place in list_workflows."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import example_workflows, mcp_routes, mcp_tools, workflow_route  # noqa: E402

NAMES = {
    "UNETLoader": ["unet_name", "weight_dtype"],
    "LoraLoader": ["lora_name", "strength_model", "strength_clip"],
    "KSampler": ["seed", "control_after_generate", "steps", "cfg", "sampler_name", "scheduler", "denoise"],
    "KSamplerAdvanced": ["add_noise", "noise_seed", "control_after_generate", "steps", "cfg", "sampler_name", "scheduler",
                         "start_at_step", "end_at_step", "return_with_leftover_noise"],
    "LatentUpscaleBy": ["upscale_method", "scale_by"],
}


def node(id_, type_, inputs=(), values=(), mode=0):
    return {"id": id_, "type": type_, "mode": mode, "inputs": [{"name": name, "link": link} for name, link in inputs],
            "widgets_values": list(values)}


def two_passes(second="Anima\\miaomiaoRealskin_anima13.safetensors"):
    """The two-pass card: a base, then enlarged and redrawn on a second model under a Tile LLLite, then a colour match."""
    nodes = [
        node(1, "UNETLoader", values=["Anima\\MiaoMiao Harem_Anima_1.5.safetensors", "default"]),
        node(16, "LoraLoader", [("model", 1)], ["style.safetensors", 1, 1]),
        node(30, "UNETLoader", values=[second, "default"]),
        node(2, "CLIPTextEncode", values=["a lake"]),
        node(6, "EmptyLatentImage", values=[832, 1216, 1]),
        node(32, "KSamplerAdvanced", [("model", 2), ("positive", 3), ("negative", 3), ("latent_image", 4)],
             ["enable", 7, "fixed", 35, 4.4, "dpmpp_2m_sde_gpu", "beta", 0, 35, "disable"]),
        node(7, "VAEDecode", [("samples", 5)]),
        node(9, "SaveImage", [("images", 6)], ["base"]),
        node(10, "VAEEncode", [("pixels", 7)]),
        node(11, "LatentUpscaleBy", [("samples", 8)], ["bislerp", 1.22]),
        node(18, "AnimaLLLiteApply_sdscripts", [("model", 9), ("image", 10)], ["animaTileRepair_v20.safetensors", 0.7]),
        node(19, "KSampler", [("model", 11), ("positive", 3), ("negative", 3), ("latent_image", 12)],
             [3, "increment", 30, 4.4, "euler", "normal", 0.85]),
        node(20, "VAEDecode", [("samples", 13)]),
        node(21, "ColorMatch", [("image_ref", 14), ("image_target", 15)]),
        node(22, "SaveImage", [("images", 16)], ["upscaled"]),
    ]
    links = [[1, 1, 0], [2, 16, 0], [3, 2, 0], [4, 6, 0], [5, 32, 0], [6, 7, 0], [7, 7, 0], [8, 10, 0], [9, 30, 0], [10, 7, 0],
             [11, 18, 0], [12, 11, 0], [13, 19, 0], [14, 7, 0], [15, 20, 0], [16, 21, 0]]
    return {"nodes": nodes, "links": [[link_id, origin, slot, 0, 0, "*"] for link_id, origin, slot in links]}


class RouteTests(unittest.TestCase):
    def line(self, workflow):
        return workflow_route.line(workflow, lambda kind: NAMES.get(kind, []))

    def test_a_two_pass_card_says_its_passes_models_and_control(self):
        self.assertEqual(self.line(two_passes()),
                         "2 passes: base steps 0-35 on MiaoMiao Harem_Anima_1.5 + LoRA style -> enlarge 1.22x, redraw 30 steps "
                         "denoise 0.85 on miaomiaoRealskin_anima13 with animaTileRepair_v20 -> then ColorMatch")

    def test_a_bypassed_redraw_leaves_one_pass(self):
        workflow = two_passes()
        next(item for item in workflow["nodes"] if item["id"] == 19)["mode"] = 4
        self.assertTrue(self.line(workflow).startswith("1 pass: base steps 0-35 on MiaoMiao Harem_Anima_1.5"))

    def test_no_sampler_no_route_and_unknown_types_stay_unnamed(self):
        self.assertEqual(self.line({"nodes": [node(1, "UNETLoader", values=["a.safetensors"])], "links": []}), "")
        self.assertIn("on MiaoMiao Harem_Anima_1.5", workflow_route.line(two_passes(), lambda kind: []))

    def test_a_card_on_disk_keeps_its_route_where_the_ai_reads_it(self):
        with tempfile.TemporaryDirectory() as directory:
            Path(directory, "recipe_1.json").write_text(json.dumps({"name": "Two", "workflow": two_passes()}), encoding="utf-8")
            with mock.patch.object(mcp_tools, "get_recipes_dir", return_value=directory), mock.patch.object(mcp_tools, "plans", return_value={}), \
                    mock.patch.object(mcp_routes, "get_recipes_dir", return_value=directory), mock.patch.object(example_workflows, "for_ai", return_value=[]):
                listed = mcp_tools.list_workflows()["workflows"][0]["route"]
                cards = list(mcp_routes._cards())
        self.assertTrue(listed.startswith("2 passes"), listed)
        self.assertEqual((cards[0][0], len(cards[0][1]), cards[0][2]), ("Two", 2, listed))


MORE = {
    "SamplerCustomAdvanced": [], "BasicScheduler": ["scheduler", "steps", "denoise"], "CFGGuider": ["cfg"], "KSamplerSelect": ["sampler_name"],
    "WanImageToVideo": ["width", "height", "length", "batch_size"], "CreateVideo": ["fps"], "EmptyLatentImage": ["width", "height", "batch_size"],
}


def flux_in_a_subgraph(switch=True):
    """A split sampler whose guider comes out of a subgraph: its loader's file from the box's value, a Power Lora
    Loader with one row on, a ComfyUI Switch picking the LoRA side."""
    inner = [
        {"id": 1, "type": "UNETLoader", "mode": 0, "inputs": [{"name": "unet_name", "type": "COMBO", "widget": {"name": "unet_name"}, "link": 1}],
         "outputs": [{"type": "MODEL"}], "widgets_values": ["other.safetensors", "default"]},
        {"id": 2, "type": "Power Lora Loader (rgthree)", "mode": 0, "inputs": [{"name": "model", "type": "MODEL", "link": 2}],
         "widgets_values": [{}, {"on": True, "lora": "style/ink.safetensors", "strength": 0.8}, {"on": False, "lora": "amy.safetensors", "strength": 1}, {}, ""]},
        {"id": 3, "type": "ComfySwitchNode", "mode": 0, "widgets_values": [switch],
         "inputs": [{"name": "on_false", "type": "MODEL", "link": 3}, {"name": "on_true", "type": "MODEL", "link": 4}]},
        {"id": 4, "type": "CFGGuider", "mode": 0, "inputs": [{"name": "model", "type": "MODEL", "link": 5}], "widgets_values": [1]},
    ]
    links = [{"id": i, "origin_id": o, "origin_slot": 0, "target_id": t, "target_slot": s, "type": k} for i, o, t, s, k in
             [(1, -10, 1, 0, "COMBO"), (2, 1, 2, 0, "MODEL"), (3, 1, 3, 0, "MODEL"), (4, 2, 3, 1, "MODEL"), (5, 3, 4, 0, "MODEL"), (6, 4, -20, 0, "GUIDER")]]
    nodes = [
        {"id": 10, "type": "sg-1", "mode": 0, "inputs": [], "outputs": [{"type": "GUIDER"}], "widgets_values": ["flux/flux1-dev.safetensors"]},
        node(2, "EmptyLatentImage", values=[1024, 1024, 1]), node(3, "KSamplerSelect", values=["euler"]), node(4, "BasicScheduler", values=["simple", 28, 1]),
        node(5, "SamplerCustomAdvanced", [("guider", 1), ("sampler", 2), ("sigmas", 3), ("latent_image", 4)]),
        node(6, "VAEDecode", [("samples", 5)]), node(7, "SaveImage", [("images", 6)], ["flux"]),
    ]
    return {"nodes": nodes, "links": [[1, 10, 0, 5, 0, "GUIDER"], [2, 3, 0, 5, 1, "SAMPLER"], [3, 4, 0, 5, 2, "SIGMAS"], [4, 2, 0, 5, 3, "LATENT"],
                                      [5, 5, 0, 6, 0, "LATENT"], [6, 6, 0, 7, 0, "IMAGE"]],
            "definitions": {"subgraphs": [{"id": "sg-1", "name": "Model", "inputs": [{"name": "unet_name", "type": "COMBO"}], "nodes": inner, "links": links}]}}


def wan_from_a_picture():
    """Two halves of a split on two models, the latent made from a loaded picture, saved as a video at its frame rate."""
    nodes = [
        node(1, "UNETLoader", values=["wan/high.safetensors", "default"]), node(2, "UNETLoader", values=["wan/low.safetensors", "default"]),
        {**node(3, "LoadImage", values=["start.png", "image"]), "outputs": [{"type": "IMAGE"}, {"type": "MASK"}]},
        node(4, "WanImageToVideo", [("start_image", 3)], [480, 832, 81, 1]),
        node(5, "KSamplerAdvanced", [("model", 1), ("positive", 4), ("negative", 4), ("latent_image", 4)],
             ["enable", 1, "fixed", 20, 3.5, "euler", "simple", 0, 10, "enable"]),
        node(6, "KSamplerAdvanced", [("model", 2), ("positive", 4), ("negative", 4), ("latent_image", 5)],
             ["disable", 1, "fixed", 20, 3.5, "euler", "simple", 10, 10000, "disable"]),
        node(7, "VAEDecode", [("samples", 6)]), {**node(8, "CreateVideo", [("images", 7)], [16]), "outputs": [{"type": "VIDEO"}]}, node(9, "SaveVideo", [("video", 8)], ["wan"]),
    ]
    return {"nodes": nodes, "links": [[link, origin, 0, 0, 0, "*"] for link, origin in [(1, 1), (2, 2), (3, 3), (4, 4), (5, 5), (6, 6), (7, 7), (8, 8)]]}


class ModernRouteTests(unittest.TestCase):
    def line(self, workflow):
        return workflow_route.line(workflow, lambda kind: {**NAMES, **MORE}.get(kind, []))

    def test_a_split_sampler_through_a_subgraph_a_switch_and_a_power_lora_loader(self):
        self.assertEqual(self.line(flux_in_a_subgraph()), "1 pass: base 28 steps on flux1-dev + LoRA ink 0.8")
        self.assertEqual(self.line(flux_in_a_subgraph(switch=False)), "1 pass: base 28 steps on flux1-dev")

    def test_a_video_from_a_picture_says_its_halves_and_what_it_puts_out(self):
        self.assertEqual(self.line(wan_from_a_picture()), "2 passes: video from picture steps 0-10 on high -> continue steps 10-20 on low"
                                                          " -> makes a video (81 frames, 16 fps)")
        stages = workflow_route.route(wan_from_a_picture(), lambda kind: {**NAMES, **MORE}.get(kind, []))[0]
        self.assertEqual([(stage["job"], stage["model"], stage["state"]) for stage in stages], [("video from picture", "high", "run"), ("continue", "low", "run")])

    def test_an_edit_a_sound_and_a_cloud_only_card(self):
        edit = two_passes()
        edit["nodes"].append({**node(40, "LoadImage", values=["in.png", "image"]), "outputs": [{"type": "IMAGE"}]})
        edit["nodes"].append(node(41, "VAEEncode", [("pixels", 40)]))
        next(item for item in edit["nodes"] if item["id"] == 32)["inputs"][3]["link"] = 41
        edit["links"] += [[40, 40, 0, 0, 0, "IMAGE"], [41, 41, 0, 0, 0, "LATENT"]]
        self.assertTrue(self.line(edit).startswith("2 passes: edit picture steps 0-35"), self.line(edit))
        sound = {"nodes": [node(1, "CheckpointLoaderSimple", values=["ace_step.safetensors"]), node(2, "EmptyAceStepLatentAudio", values=[120, 1]),
                           node(3, "KSampler", [("model", 1), ("positive", 9), ("negative", 9), ("latent_image", 2)], [1, "fixed", 50, 5, "euler", "simple", 1]),
                           node(4, "VAEDecodeAudio", [("samples", 3)]),
                           {**node(5, "SaveAudio", [("audio", 4)]), "inputs": [{"name": "audio", "type": "AUDIO", "link": 4}]}, node(9, "TextEncodeAceStepAudio")],
                 "links": [[1, 1, 0, 0, 0, "MODEL"], [2, 2, 0, 0, 0, "LATENT"], [3, 3, 0, 0, 0, "LATENT"], [4, 4, 0, 0, 0, "AUDIO"], [9, 9, 0, 0, 0, "CONDITIONING"]]}
        self.assertEqual(self.line(sound), "1 pass: audio 50 steps on ace_step -> makes audio")
        self.assertEqual(self.line({"nodes": [node(1, "GeminiImage2Node", values=["a cat"]), node(2, "SaveImage", [("images", 1)])],
                                    "links": [[1, 1, 0, 0, 0, "IMAGE"]]}), "", "a cloud node is no pass: nothing made up")


if __name__ == "__main__":
    unittest.main()
