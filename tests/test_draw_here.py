"""What Home's box draws with on its own (api/draw_here.py): the main models an example of AMB's suits, and that example
on the one chosen, at a size its family was made for."""
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import draw_here, example_workflows as examples, model_advice, usage_ledger  # noqa: E402

BASES = {"xl.safetensors": "Illustrious", "old.safetensors": "SD 1.5", "film.safetensors": "LTXV", "who.safetensors": "",
         "anima.safetensors": "Anima", "moss.safetensors": "MOSS Image"}


def here(clip="qwen.safetensors"):
    def one(field, names):
        return {"input": {"required": {field: [names]}}}
    return {"CheckpointLoaderSimple": one("ckpt_name", ["film.safetensors", "who.safetensors", "xl.safetensors", "old.safetensors"]),
            "UNETLoader": one("unet_name", ["moss.safetensors", "anima.safetensors"]),
            "CLIPLoader": one("clip_name", [clip] if clip else []), "VAELoader": one("vae_name", ["vae.safetensors"])}


class DrawHereTests(unittest.TestCase):
    def setUp(self):
        self.info, self.records, self.drawn = here(), {}, {}
        self.fills = {"CheckpointLoaderSimple": "xl.safetensors", "UNETLoader": "anima.safetensors", "LoadImage": "",
                      "CLIPLoader": "qwen.safetensors", "VAELoader": "vae.safetensors", "AnimaLLLiteApply_sdscripts": "",
                      "moss": {"UNETLoader": "moss.safetensors", "CLIPLoader": "qwen9b.safetensors", "VAELoader": "flux2.safetensors"}}
        for patch in (mock.patch.object(examples, "_here", lambda: self.info), mock.patch.object(examples, "_fills", lambda info: self.fills),
                      mock.patch.object(model_advice, "_main_base", lambda value: BASES[value]),
                      mock.patch.object(model_advice, "main_path", lambda value: value),
                      mock.patch.object(model_advice, "_record", lambda path: self.records.get(path)),
                      mock.patch.object(usage_ledger, "read", lambda: {"models": self.drawn})):
            patch.start()
            self.addCleanup(patch.stop)

    def test_the_models_an_example_suits_are_offered_the_known_ones_first(self):
        self.assertEqual([(item["value"], item["example"]) for item in draw_here.models()], [
            ("xl.safetensors", "text_to_picture"), ("old.safetensors", "text_to_picture"),
            ("anima.safetensors", "text_to_picture_anima"), ("moss.safetensors", "text_to_picture_moss"), ("who.safetensors", "text_to_picture")],
            "a film model stays out")

    def test_the_one_drawn_with_last_comes_first(self):
        self.drawn = {"old.safetensors": [100, 9], "anima.safetensors": [200, 1]}
        self.assertEqual([item["value"] for item in draw_here.models()], ["anima.safetensors", "old.safetensors", "xl.safetensors", "moss.safetensors", "who.safetensors"])

    def test_it_runs_the_way_its_author_did(self):
        def run():
            return next(node["widgets_values"][2:4] for node in draw_here.workflow("xl.safetensors")["workflow"]["nodes"] if node["type"] == "KSampler")
        own = run()
        self.records["xl.safetensors"] = {"images": [{"meta": {"steps": 6, "cfgScale": 1.5}}, {"meta": {"steps": 8, "cfgScale": 2}}, {"meta": {"steps": 60}}, {"meta": None}]}
        self.assertEqual(run(), [8, 1.5], "a fast model at 28 steps and cfg 5.5 is burnt")
        self.records["xl.safetensors"] = {"images": [{"meta": {"steps": 150}}]}
        self.assertEqual(run(), [draw_here.MOST_STEPS, own[1]])
        self.records["xl.safetensors"] = {"images": [{"meta": {"prompt": "x"}}]}
        self.assertEqual(run(), own, "nothing said: the example's own")

    def test_a_family_whose_other_files_are_missing_is_not_offered(self):
        self.fills["CLIPLoader"] = ""
        self.assertNotIn("anima.safetensors", [item["value"] for item in draw_here.models()])
        self.assertIsNone(draw_here.workflow("anima.safetensors"))
        self.assertIsNotNone(draw_here.workflow("moss.safetensors"), "it has files of its own")
        self.fills["moss"]["VAELoader"] = ""
        self.assertNotIn("moss.safetensors", [item["value"] for item in draw_here.models()])

    def test_the_example_opens_on_the_chosen_model_at_its_familys_size(self):
        def of(made, kind):
            return next(node["widgets_values"] for node in made["workflow"]["nodes"] if node["type"] == kind)
        old = draw_here.workflow("old.safetensors")
        self.assertEqual(of(old, "CheckpointLoaderSimple")[0], "old.safetensors")
        self.assertEqual(of(old, "EmptyLatentImage"), [512, 768, 1])
        self.assertEqual(of(draw_here.workflow("xl.safetensors"), "EmptyLatentImage"), [832, 1216, 1])
        anima = draw_here.workflow("anima.safetensors")
        self.assertEqual((of(anima, "UNETLoader")[0], of(anima, "CLIPLoader")[0]), ("anima.safetensors", "qwen.safetensors"))
        moss = draw_here.workflow("moss.safetensors")
        self.assertEqual([of(moss, kind)[0] for kind in ("UNETLoader", "CLIPLoader", "VAELoader")], ["moss.safetensors", "qwen9b.safetensors", "flux2.safetensors"])
        self.assertEqual((of(moss, "CLIPLoader")[1], of(moss, "EmptyFlux2LatentImage"), of(moss, "KSampler")[2:]), ("moss_image", [832, 1216, 1], [28, 4, "euler", "simple", 1]))
        self.assertEqual(len([node for node in anima["workflow"]["nodes"] if node["type"] == "KSampler"]), 1, "one pass: nothing to wait for twice")
        self.assertIsNone(draw_here.workflow("film.safetensors"))
        self.assertIsNone(draw_here.workflow(os.path.join("..", "xl.safetensors")), "only what the loader lists")


if __name__ == "__main__":
    unittest.main()
