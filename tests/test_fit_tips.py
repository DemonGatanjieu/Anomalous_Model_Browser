"""Heads-ups on ways and node types that go wrong on some canvases (api/fit_tips.py, api/fit_tips.json): on an
Anima canvas FaceDetailer is flagged with the ways to take instead, where the AI reads the ways and where it puts
that way or node on the canvas; on SDXL, SD 1.5 or a model not known nothing is added, nothing more is asked, and
what is built is the same. No ComfyUI, no page."""
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import fit_tips, mcp_canvas_edit, mcp_plans, mcp_task_tools, mcp_tool_sets, reference_blocks  # noqa: E402

DETECTORS = {"input": {"required": {"model_name": [["bbox/hand_yolov8s.pt", "bbox/face_yolov8m.pt"]]}}}
LLLITES = {"input": {"required": {"lllite_name": [["anima-lllite-inpainting-v2.safetensors"]]}}}
EVERYTHING = {kind: {} for block in reference_blocks.BLOCKS.values() for kind in block["packs"]} | {
    "UltralyticsDetectorProvider": DETECTORS, "AnimaLLLiteApply_sdscripts": LLLITES}
NO_CROP = {kind: value for kind, value in EVERYTHING.items() if kind not in ("InpaintCropImproved", "InpaintStitchImproved")}
NO_LLLITE = {kind: value for kind, value in EVERYTHING.items() if kind != "AnimaLLLiteApply_sdscripts"}
BASES = {"anima.safetensors": "Anima", "illustrious.safetensors": "Illustrious", "sd15.safetensors": "SD 1.5", "mystery.safetensors": ""}
CROP_CALL = reference_blocks.call("inpaint_crop_stitch")


def asked(base):
    """A canvas whose model has base model `base`, and the list of times it was asked."""
    times = []
    return fit_tips.Facts(lambda: times.append(1) or base), times


def keep_switches_apart(case):
    folder = tempfile.TemporaryDirectory()
    case.addCleanup(folder.cleanup)
    patcher = mock.patch.object(reference_blocks, "_off_path", return_value=os.path.join(folder.name, "ai_blocks.json"))
    patcher.start()
    case.addCleanup(patcher.stop)


class TipTests(unittest.TestCase):
    def setUp(self):
        keep_switches_apart(self)

    def test_on_anima_facedetailer_is_flagged_with_crop_and_stitch_instead(self):
        facts, _ = asked("Anima")
        for found in (fit_tips.about(["detail_face_hands"], (), facts, EVERYTHING), fit_tips.about((), ["FaceDetailer"], facts, EVERYTHING)):
            self.assertEqual(len(found), 1, "one sentence, the way or its node")
            self.assertTrue(found[0].startswith("Anima canvas: FaceDetailer often breaks faces"))
            self.assertIn(f"Instead: {CROP_CALL} one face at a time, each with its own prompt", found[0])
            self.assertTrue(found[0].endswith(fit_tips.GOES_ON), "a heads-up, not a lock")
            self.assertLess(len(found[0]), 500, "short: it rides on an answer")
        self.assertEqual(len(fit_tips.about(["detail_face_hands"], ["FaceDetailer", "FaceDetailerPipe"], facts, EVERYTHING)), 1, "said once")

    def test_sdxl_sd15_and_unknown_models_get_nothing(self):
        for base in ("Illustrious", "SDXL 1.0", "Pony", "SD 1.5", "Flux.1 D", "", "Other"):
            with self.subTest(base=base):
                self.assertEqual(fit_tips.about(["detail_face_hands"], ["FaceDetailer"], asked(base)[0], EVERYTHING), [])

    def test_ways_and_nodes_no_tip_is_about_ask_nothing(self):
        facts, times = asked("Anima")
        self.assertEqual(fit_tips.about(["inpaint_crop_stitch", "upscale_tile", "fix_hands"], ["KSampler", "VAEDecode"], facts, EVERYTHING), [])
        self.assertEqual(times, [], "the canvas's model is not asked for")
        calls = []
        fit_tips.about(["detail_face_hands"], (), fit_tips.Facts(lambda: "Illustrious"), lambda: calls.append(1) or EVERYTHING)
        self.assertEqual(calls, [], "nor the node list, when nothing speaks")

    def test_instead_names_only_ways_this_comfyui_runs_and_the_user_has_on(self):
        facts, _ = asked("Anima")
        self.assertNotIn(CROP_CALL, fit_tips.about(["detail_face_hands"], (), facts, NO_CROP)[0], "its pack not installed")
        self.assertNotIn(CROP_CALL, fit_tips.about(["detail_face_hands"], (), facts, NO_LLLITE)[0], "on Anima it needs the LLLite pack too")
        self.assertIn(CROP_CALL, fit_tips.about(["detail_face_hands"], (), facts, EVERYTHING)[0])
        reference_blocks.set_on("inpaint_crop_stitch", False)
        self.assertNotIn(CROP_CALL, fit_tips.about(["detail_face_hands"], (), facts, None)[0], "turned off in the Ways panel")
        reference_blocks.set_on("upscale_tile", False)
        found = fit_tips.about(["detail_face_hands"], (), facts, None)[0]
        self.assertNotIn("Instead:", found, "no way left to name")
        self.assertIn("pasted-on look", found, "what goes wrong is still said")

    def test_a_card_condition_and_both_conditions_together(self):
        tips = fit_tips.check([{"id": "small_card", "ways": ["upscale_tiled"], "when": {"card_gb_at_most": 8}, "say": "Slow here."},
                               {"id": "both", "nodes": ["X"], "when": {"families": ["Anima"], "card_gb_at_most": 8}, "say": "Both."}], reference_blocks.BLOCKS)
        with mock.patch.object(fit_tips, "TIPS", tips):
            self.assertEqual(fit_tips.about(["upscale_tiled"], (), fit_tips.Facts(card_gb=lambda: 6.0)), [f"6 GB card: Slow here. {fit_tips.GOES_ON}"])
            for memory in (12.0, None):
                self.assertEqual(fit_tips.about(["upscale_tiled"], (), fit_tips.Facts(card_gb=lambda: memory)), [])
            self.assertEqual(fit_tips.about((), ["X"], fit_tips.Facts(lambda: "Anima", lambda: 6.0)), [f"Anima canvas, 6 GB card: Both. {fit_tips.GOES_ON}"])
            self.assertEqual(fit_tips.about((), ["X"], fit_tips.Facts(lambda: "Illustrious", lambda: 6.0)), [])
            self.assertEqual(fit_tips.about((), ["X"], fit_tips.Facts(lambda: "Anima", lambda: 24.0)), [])

    def test_the_data_file_is_checked(self):
        good = {"id": "t", "ways": ["detail_face_hands"], "when": {"families": ["Anima"]}, "say": "Breaks."}
        for bad, words in ((good | {"colour": 1}, "unknown keys"), (good | {"ways": ["nope"]}, "no way"),
                           ({**good, "ways": [], "nodes": []}, "names ways or nodes"), (good | {"when": {}}, "when takes"),
                           (good | {"when": {"vram": 6}}, "when takes"), (good | {"when": {"families": [""]}}, "when takes"),
                           (good | {"when": {"card_gb_at_most": True}}, "when takes"), (good | {"say": "x" * 300}, "at most"),
                           (good | {"instead": [{"way": "upscale_tile"}]}, "its how"), (good | {"nodes": [""]}, "node type names")):
            with self.subTest(words=words), self.assertRaisesRegex(ValueError, words):
                fit_tips.check([bad], reference_blocks.BLOCKS)
        with self.assertRaisesRegex(ValueError, "its own id"):
            fit_tips.check([good, good], reference_blocks.BLOCKS)
        self.assertTrue(fit_tips.TIPS, "the shipped file loads")


class DirectoryTests(unittest.TestCase):
    def setUp(self):
        keep_switches_apart(self)

    def test_the_ways_directory_flags_facedetailer_on_anima_only(self):
        found = fit_tips.directory(EVERYTHING, asked("Anima")[0])
        self.assertEqual(list(found), ["heads_up"])
        self.assertTrue(found["heads_up"][0].startswith(reference_blocks.call("detail_face_hands") + ": Anima canvas: FaceDetailer"))
        for base in ("Illustrious", "SD 1.5", ""):
            self.assertEqual(fit_tips.directory(EVERYTHING, asked(base)[0]), {})

    def test_a_way_that_does_not_run_here_or_is_off_asks_nothing(self):
        facts, times = asked("Anima")
        self.assertEqual(fit_tips.directory({"KSampler": {}}, facts), {}, "Impact Pack not installed")
        reference_blocks.set_on("detail_face_hands", False)
        self.assertEqual(fit_tips.directory(EVERYTHING, facts), {}, "turned off")
        self.assertEqual(times, [], "the page is not asked")

    def test_begin_task_and_get_situation_carry_it_on_anima(self):
        def blocks(base, ctx=None):
            with mock.patch.object(fit_tips, "page_base", return_value=base), \
                    mock.patch.object(mcp_canvas_edit, "object_info", return_value=EVERYTHING):
                return mcp_task_tools._blocks(ctx or {"base_url": "http://comfy"})
        plain = blocks("Illustrious")
        self.assertNotIn("heads_up", plain)
        self.assertEqual({key: value for key, value in blocks("Anima").items() if key != "heads_up"}, plain, "the rest as it was")
        self.assertIn("FaceDetailer", blocks("Anima")["heads_up"][0])
        result = {"structuredContent": {"task": None}, "content": [{"type": "text", "text": "{}"}]}
        with mock.patch.object(fit_tips, "page_base", return_value="Anima"), \
                mock.patch.object(mcp_tool_sets, "object_info", return_value=EVERYTHING):
            mcp_tool_sets.chat_start(result, "get_situation", ["get_situation"], {}, False)
        self.assertIn("FaceDetailer", result["structuredContent"]["blocks"]["heads_up"][0])

    def test_no_page_leaves_the_directory_as_ever(self):
        with mock.patch("api.mcp_bridge.ask_page", side_effect=RuntimeError("no page")):
            self.assertEqual(fit_tips.page_base(), "")
        with mock.patch("api.mcp_bridge.ask_page", return_value={"model": "anima.safetensors"}), \
                mock.patch("api.model_advice._main_base", side_effect=BASES.get):
            self.assertEqual(fit_tips.page_base(), "Anima")


class CanvasTests(unittest.TestCase):
    """add_nodes and add_node: the heads-up rides on the answer; the group built and the page's calls are unchanged."""

    def setUp(self):
        keep_switches_apart(self)
        self.model = "anima.safetensors"
        self.page = mock.patch.object(mcp_canvas_edit, "_page", side_effect=self.answer).start()
        for patcher in (mock.patch.object(mcp_canvas_edit, "object_info", return_value=EVERYTHING),
                        mock.patch.object(mcp_canvas_edit.model_advice, "_main_base", side_effect=BASES.get)):
            patcher.start()
        self.addCleanup(mock.patch.stopall)

    def answer(self, action, payload=None, **_):
        return {"model": self.model, "loras": []} if action == "block_model" else {"nodes": {}, "reaches_output": True}

    def on(self, model, call):
        self.model = model
        self.page.reset_mock()
        answer = call()
        built = next((args[0][1] for args in self.page.call_args_list if args[0][0] in ("add_nodes", "add_node")), None)
        return answer, built, [args[0][0] for args in self.page.call_args_list]

    def test_the_face_way_on_anima_and_on_sdxl_builds_the_same_group(self):
        build = lambda: mcp_canvas_edit.add_nodes({}, use="detail")  # noqa: E731
        anima, anima_built, _ = self.on("anima.safetensors", build)
        sdxl, sdxl_built, _ = self.on("illustrious.safetensors", build)
        self.assertEqual(anima["block"], "detail_face_hands", "the AI's choice is still built")
        self.assertIn("FaceDetailer often breaks faces", anima["heads_up"][0])
        self.assertNotIn("heads_up", sdxl)
        self.assertEqual(anima_built, sdxl_built, "the same nodes either way")
        self.assertEqual(anima["next"], sdxl["next"], "and the same next step")

    def test_other_ways_on_anima_say_nothing(self):
        answer, _, _ = self.on("anima.safetensors", lambda: mcp_canvas_edit.add_nodes({}, block="inpaint_crop_stitch", image="a.png"))
        self.assertNotIn("heads_up", answer)
        self.assertIn("one face a pass, each with its own prompt", answer["next"], "the way's own word on several faces")

    def test_a_facedetailer_node_alone_or_in_a_group_on_anima(self):
        alone, _, asked_page = self.on("anima.safetensors", lambda: mcp_canvas_edit.add_node({}, "FaceDetailer", near_node_id=4))
        self.assertIn("FaceDetailer often breaks faces", alone["heads_up"][0])
        self.assertEqual(asked_page, ["add_node", "block_model"], "the model of the sampler it went by")
        group = {"d": {"class_type": "FaceDetailerPipe", "inputs": {}}}
        self.assertIn("heads_up", self.on("anima.safetensors", lambda: mcp_canvas_edit.add_nodes({}, nodes=group))[0])
        self.assertNotIn("heads_up", self.on("sd15.safetensors", lambda: mcp_canvas_edit.add_node({}, "FaceDetailer"))[0])

    def test_any_other_node_asks_the_page_nothing_more(self):
        answer, _, asked_page = self.on("anima.safetensors", lambda: mcp_canvas_edit.add_node({}, "KSampler", near_node_id=4))
        self.assertEqual(asked_page, ["add_node"])
        self.assertNotIn("heads_up", answer)

    def test_a_page_that_cannot_say_the_model_leaves_the_answer_as_it_was(self):
        def refuse(action, payload=None, **_):
            if action == "block_model":
                raise mcp_canvas_edit.ToolError("no sampler")
            return {"nodes": {}, "reaches_output": True}
        self.page.side_effect = refuse
        self.assertNotIn("heads_up", mcp_canvas_edit.add_node({}, "FaceDetailer"))


class PlanTests(unittest.TestCase):
    def setUp(self):
        keep_switches_apart(self)

    def propose(self, base, built):
        steps = [{"block": "picture", "model": "diffusion_models:0:x.safetensors"}, {"block": "detail_face_hands", "model": None}]
        with mock.patch.object(mcp_plans, "resolve", return_value=steps), \
                mock.patch.object(mcp_plans, "_shown", return_value={"panel": "p", **built}), \
                mock.patch.object(mcp_plans, "_model", return_value=("x", "diffusion_models", base)):
            return mcp_plans.propose({}, [])

    def test_a_plan_with_the_face_way_on_an_anima_picture(self):
        self.assertIn("FaceDetailer", self.propose("Anima", {})["heads_up"][0], "the card's steps")
        self.assertIn("heads_up", self.propose("Anima", {"built": ["picture", "detail_face_hands"]}))
        self.assertNotIn("heads_up", self.propose("Anima", {"built": ["picture"]}), "the user dropped the step")
        self.assertEqual(self.propose("Illustrious", {}), {"panel": "p"})


if __name__ == "__main__":
    unittest.main()
