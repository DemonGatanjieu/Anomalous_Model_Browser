"""Reading a skeleton or a depth map from a picture in ComfyUI's queue, and the user's own way to do it."""
import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from api import control_extract as extract, extract_ways, local_guard, media_veils, pose_presets, reference_blocks, sandbox

AUX = {kind: {} for kind in ("LoadImage", "PreviewImage", "SaveImage", "ImageScale", "DWPreprocessor", "OpenposePreprocessor",
                             "DepthAnythingV2Preprocessor", "MiDaS-DepthMapPreprocessor")}
BASE = "http://127.0.0.1:1"


def node(kind, title="", **inputs):
    return {"class_type": kind, "inputs": inputs, **({"_meta": {"title": title}} if title else {})}


class FakeComfy:
    """ComfyUI's own routes as control_extract asks them."""
    def __init__(self):
        self.prompt, self.history, self.queue, self.asked = None, {}, {"queue_running": [], "queue_pending": []}, []

    def __call__(self, _base, method, path, body=None):
        self.asked.append((method, path, body))
        if path == "/prompt":
            self.prompt = body
            self.queue["queue_pending"] = [[1, "other"], [2, "mine"]]
            return 200, {"prompt_id": "mine"}
        if path == "/queue":
            return 200, self.queue
        return 200, {"mine": self.history["mine"]} if method == "GET" and "mine" in self.history else {}


class ControlExtractTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for name in ("user", "input", "output", "temp"):
            (self.root / name).mkdir()
            self.patch(mock.patch.object(extract.folder_paths, "get_" + name + "_directory", return_value=str(self.root / name)))
        (self.root / "output" / "day").mkdir()
        (self.root / "output" / "day" / "a.png").write_bytes(b"x")
        self.patch(mock.patch.object(extract, "installed", return_value=dict(AUX)))
        self.patch(mock.patch.object(reference_blocks, "turned_off", return_value=set()))
        self.patch(mock.patch.dict(extract._jobs, clear=True))
        self.comfy = FakeComfy()
        self.patch(mock.patch.object(extract, "_comfy", self.comfy))

    def patch(self, patcher):
        started = patcher.start()
        self.addCleanup(patcher.stop)
        return started

    def why(self, reason, call, *args, **kwargs):
        with self.assertRaises(extract.ExtractError) as caught:
            call(*args, **kwargs)
        self.assertEqual(caught.exception.reason, reason)

    def test_the_built_in_way_takes_what_is_installed(self):
        self.assertEqual(extract.builtin("pose")["node"], "DWPreprocessor")
        without = {kind: {} for kind in AUX if kind not in ("DWPreprocessor", "DepthAnythingV2Preprocessor")}
        self.assertEqual(extract.builtin("pose", without)["node"], "OpenposePreprocessor")
        self.assertEqual(extract.builtin_prompt("depth", without)["depth"]["class_type"], "MiDaS-DepthMapPreprocessor")
        bare = {"LoadImage": {}, "PreviewImage": {}}
        self.assertEqual((extract.builtin("pose", bare)["usable"], extract.builtin("pose", bare)["pack"]), (False, "comfyui_controlnet_aux"))
        self.why("pack", extract.builtin_prompt, "pose", bare)
        shown = {item["name"]: item for item in reference_blocks.status({**bare, "OpenposePreprocessor": {}})}
        self.assertTrue(shown["extract_pose"]["usable"])
        self.assertFalse(shown["extract_depth"]["usable"])
        with mock.patch.object(reference_blocks, "turned_off", return_value={"extract_pose"}):
            self.why("off", extract.builtin_prompt, "pose")

    def test_only_a_picture_in_comfyuis_folders_is_read(self):
        self.assertEqual(extract.source_value({"type": "output", "image": "day\\a.png"}), "day/a.png [output]")
        for bad in (None, {}, {"image": "../user/x.png"}, {"image": "C:/x.png"}, {"type": "user", "image": "a.png"},
                    {"type": ["output"], "image": "a.png"}, {"type": "output", "image": "day/a.json"}, {"image": "a\x00.png"}):
            with self.subTest(source=bad):
                self.why("source", extract.source_value, bad)
        self.why("gone", extract.source_value, {"type": "output", "image": "day/b.png"})

    def test_a_workflow_is_cut_to_the_one_result(self):
        prompt = {"1": node("LoadImage", image="old.png", upload="image"), "2": node("ImageScale", image=["1", 0]),
                  "3": node("DWPreprocessor", image=["2", 0]), "4": node("SaveImage", images=["3", 0], filename_prefix="x"),
                  "5": node("SaveImage", images=["1", 0]), "9": node("NotHere")}
        nodes, result = extract.prepared(prompt, "pose", "a.png [temp]")
        self.assertEqual(set(nodes), {"1", "2", "3", result}, "what the result does not need is left out, other saves too")
        self.assertEqual(nodes["1"]["inputs"], {"image": "a.png [temp]"})
        self.assertEqual(nodes[result], {"class_type": "PreviewImage", "inputs": {"images": ["3", 0]}})
        self.assertEqual(prompt["1"]["inputs"]["image"], "old.png", "the page's own is left as it was")
        # No view at all: the reader itself is the result.
        nodes, result = extract.prepared({"1": node("LoadImage", image="x"), "2": node("MiDaS-DepthMapPreprocessor", image=["1", 0])}, "depth", "a.png")
        self.assertEqual(nodes[result]["inputs"]["images"], ["2", 0])

    def test_several_pictures_or_results_need_a_title(self):
        prompt = {"1": node("LoadImage", image="a"), "2": node("LoadImage", "AMB 输入", image="b"),
                  "3": node("ImageScale", image=["2", 0], other=["1", 0]), "4": node("PreviewImage", images=["3", 0]),
                  "5": node("PreviewImage", "AMB output", images=["2", 0])}
        nodes, result = extract.prepared(prompt, "depth", "a.png")
        self.assertEqual((set(nodes), nodes["2"]["inputs"]["image"]), ({"2", result}, "a.png"))
        del prompt["5"]["_meta"]
        self.why("outputs", extract.prepared, prompt, "depth", "a.png")
        del prompt["2"]["_meta"]
        self.why("inputs", extract.prepared, prompt, "depth", "a.png")
        self.why("no_input", extract.prepared, {"4": node("PreviewImage")}, "depth", "a.png")
        self.why("no_output", extract.prepared, {"1": node("LoadImage", image="a")}, "depth", "a.png")
        self.why("nodes", extract.prepared, {"1": node("LoadImage", image="a"), "2": node("Gone", image=["1", 0]),
                                             "3": node("PreviewImage", images=["2", 0])}, "depth", "a.png")
        loop = {"1": node("LoadImage", image="a"), "2": node("ImageScale", image=["3", 0], b=["1", 0]),
                "3": node("ImageScale", image=["2", 0]), "4": node("PreviewImage", images=["3", 0])}
        self.assertEqual(len(extract.prepared(loop, "depth", "a.png")[0]), 4, "a loop ends (ComfyUI refuses it)")
        for bad in (None, {}, [], {"1": 5}, {"1": {"class_type": "LoadImage"}}):
            self.why("workflow", extract.prepared, bad, "depth", "a.png")

    def test_a_run_is_queued_followed_read_and_its_history_removed(self):
        started = extract.start({"kind": "pose", "source": {"type": "output", "image": "day/a.png"}}, BASE)
        self.assertEqual(self.comfy.prompt["client_id"], "anomalous-extract", "never the open page's id")
        self.assertEqual(self.comfy.prompt["prompt"]["picture"]["inputs"]["image"], "day/a.png [output]")
        self.assertEqual(extract.job(started["job"], BASE), {"state": "queued", "ahead": 1})
        self.comfy.queue = {"queue_running": [[2, "mine"]], "queue_pending": []}
        self.assertEqual(extract.job(started["job"], BASE)["state"], "running")
        self.comfy.history["mine"] = {"status": {"status_str": "success", "completed": True}, "outputs": {
            "skeleton": {"openpose_json": ["[{}]"]}, "amb_result": {"images": [{"filename": "p.png", "subfolder": "", "type": "temp"}]}}}
        done = extract.job(started["job"], BASE)
        self.assertEqual(done, {"state": "done", "kind": "pose", "openpose_json": "[{}]", "image": {"type": "temp", "image": "p.png"}})
        self.assertEqual([body for method, path, body in self.comfy.asked if method == "POST" and path == "/history"], [{"delete": ["mine"]}])
        self.comfy.history.clear()
        self.assertEqual(extract.job(started["job"], BASE), done, "an answer lost on the way can be asked for again")

    def test_a_failed_refused_lost_or_stopped_run_says_so(self):
        source = {"type": "output", "image": "day/a.png"}
        def after(status, outputs=None):
            extract._jobs.clear()
            self.comfy.history = {"mine": {"status": status, "outputs": outputs or {}}}
            return extract.job(extract.start({"kind": "depth", "source": source}, BASE)["job"], BASE)
        error = lambda words: {"status_str": "error", "messages": [["execution_start", {}], ["execution_error", {"exception_message": words}]]}  # noqa: E731
        self.assertEqual(after(error("CUDA out of memory"))["reason"], "memory")
        self.assertEqual(after(error("no such file"))["detail"], "no such file")
        self.assertEqual(after({"status_str": "error", "messages": [["execution_interrupted", {}]]}), {"state": "cancelled"})
        self.assertEqual(after({"status_str": "success"})["reason"], "empty")
        self.comfy.history = {}
        job = extract.start({"kind": "depth", "source": source}, BASE)["job"]
        self.assertEqual(extract.cancel(job, BASE), {"state": "cancelled"})
        self.assertIn(("POST", "/queue", {"delete": ["mine"]}), self.comfy.asked)
        job = extract.start({"kind": "depth", "source": source}, BASE)["job"]
        self.comfy.queue = {"queue_running": [[2, "mine"]], "queue_pending": []}
        extract.cancel(job, BASE)
        self.assertIn(("POST", "/interrupt", {"prompt_id": "mine"}), self.comfy.asked, "this run only")
        job = extract.start({"kind": "depth", "source": source}, BASE)["job"]
        self.comfy.queue = {"queue_running": [], "queue_pending": []}
        self.assertEqual([extract.job(job, BASE)["state"] for _ in range(6)], ["running"] * 5 + ["cancelled"])
        with mock.patch.object(extract, "_comfy", return_value=(400, {"node_errors": {"1": {"errors": [{"details": "bad value"}]}}})):
            with self.assertRaises(extract.ExtractError) as caught:
                extract.start({"kind": "depth", "source": source}, BASE)
        self.assertEqual((caught.exception.reason, caught.exception.detail), ("refused", "bad value"))

    def test_the_users_own_way_is_a_saved_workflow_and_falls_back_when_gone(self):
        recipes = self.root / "recipes"
        recipes.mkdir()
        (recipes / "recipe_1.json").write_text(json.dumps({"name": "My depth", "workflow": {"nodes": []}}), encoding="utf-8")
        with mock.patch("api.recipe_store.get_recipes_dir", return_value=str(recipes)):
            self.assertIsNone(extract_ways.ways()["depth"]["own"])
            chosen = extract_ways.choose({"kind": "depth", "filename": "recipe_1.json"})
            self.assertEqual(chosen["depth"]["own"], {"filename": "recipe_1.json", "name": "My depth"})
            self.assertIsNone(chosen["pose"]["own"])
            for bad in ({"kind": "x", "filename": None}, {"kind": "pose", "filename": "../a.json"}, {"kind": "pose", "filename": 3}, {"kind": "pose", "filename": "a.txt"}):
                with self.subTest(bad=bad), self.assertRaises((ValueError, FileNotFoundError)):
                    extract_ways.choose(bad)
            (recipes / "recipe_1.json").unlink()
            self.assertEqual((extract_ways.ways()["depth"]["own"], extract_ways.ways()["depth"]["gone"]), (None, True))
            self.assertFalse(extract_ways.choose({"kind": "depth", "filename": None})["depth"]["gone"])

    def test_an_asset_keeps_the_veil_of_the_picture_it_was_read_from(self):
        people = pose_presets.read("wave")["people"]
        source = {"type": "output", "image": "day/a.png"}
        with mock.patch.object(media_veils, "output_veil", return_value="hide") as veil:
            saved = pose_presets.save({"name": "one", "people": people, "title": {"zh": "a", "en": "a"}, "from": source})
            veil.assert_called_once()
        self.assertEqual((saved["veil"], saved["title"]["zh"]), ("hide", "姿势"), "the file's name may say what is covered")
        again = pose_presets.save({"name": "one", "people": people, "revision": saved["revision"]})
        self.assertEqual(again["veil"], "hide", "an edit keeps it")
        with mock.patch.object(media_veils, "output_veil", return_value=None):
            saved = pose_presets.save({"name": "two", "people": people, "title": {"zh": "a", "en": "a"}, "from": source})
        self.assertEqual((saved.get("veil"), saved["title"]["zh"]), (None, "a"))
        with self.assertRaises(ValueError):
            pose_presets.save({"name": "three", "people": people, "from": {"type": "output", "image": "../../x.png"}})

    def test_the_routes_are_for_this_computer_and_work_in_the_sandbox(self):
        async def exercise():
            app = web.Application(middlewares=[local_guard.local_only_middleware])
            extract.register_routes(app)
            async with TestClient(TestServer(app)) as client:
                away = {"X-Forwarded-For": "10.0.0.1"}
                for path in ("extract", "extract/cancel", "extract/ways"):
                    self.assertEqual((await client.post("/anomalous/" + path, json={}, headers=away)).status, 403)
                self.assertEqual((await client.get("/anomalous/extract/job?id=x", headers=away)).status, 403)
                self.assertEqual((await client.get("/anomalous/extract/job?id=x")).status, 404)
                refused = await client.post("/anomalous/extract", json={"kind": "pose", "source": {"image": "none.png"}})
                self.assertEqual((refused.status, (await refused.json())["reason"]), (409, "gone"))
                ok = await client.post("/anomalous/extract", json={"kind": "pose", "source": {"type": "output", "image": "day/a.png"}})
                self.assertEqual((await ok.json())["state"], "queued")
                way = (await (await client.get("/anomalous/extract/ways")).json())["pose"]["builtin"]
                self.assertTrue(way["usable"])
                laid = {item["class_type"]: item["inputs"] for item in way["nodes"].values()}
                self.assertIn("DWPreprocessor", laid)
                self.assertFalse(laid["LoadImage"].get("image"))  # opened on a canvas, it waits for the user's picture
        with mock.patch.object(local_guard, "REMOTE_CHANGES", False):
            asyncio.run(exercise())
        self.assertLessEqual({"/anomalous/extract", "/anomalous/extract/cancel", "/anomalous/extract/ways"}, sandbox.ALLOWED)
        with mock.patch.object(sandbox, "_on", [True]):
            self.assertIn(sandbox.FOLDER, str(pose_presets.library("depth")))
            self.assertIn(sandbox.FOLDER, extract_ways._path())


if __name__ == "__main__":
    unittest.main()
