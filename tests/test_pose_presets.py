import asyncio
import hashlib
import io
import json
import math
import sys
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image, PngImagePlugin
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from api import local_guard, mcp_canvas_edit, pose_presets as poses, pose_render as render, pose_routes, pose_wiring, reference_blocks


class PoseTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        paths = mock.patch.dict(poses.folder_paths.folder_names_and_paths, {"controlnet": ([str(self.root / "models")], {".safetensors"})}, clear=True)
        paths.start()
        self.addCleanup(paths.stop)
        self.models = self.root / "models"
        self.models.mkdir()
        for key, filename in [("thibauld_openpose_sdxl", "sdxl-openpose.safetensors"),
                              ("union_promax_sdxl", "sdxl-union-promax.safetensors"),
                              ("openpose_sd15_fp16", "verified.safetensors"),
                              ("anima_lllite_pose", "anima-lllite-pose.safetensors")]:
            data = (key + "-fixture").encode()
            (self.models / filename).write_bytes(data)
            patch = mock.patch.dict(reference_blocks.MODELS[key], size=len(data), sha256=hashlib.sha256(data).hexdigest())
            patch.start()
            self.addCleanup(patch.stop)
        for name in ("user", "input", "output", "temp"):
            (self.root / name).mkdir()
            p = mock.patch.object(poses.folder_paths, "get_" + name + "_directory", return_value=str(self.root / name))
            p.start()
            self.addCleanup(p.stop)

    def test_imported_frame_proportions_survive_edit_render_and_ai(self):
        from api import pose_actions
        source = poses.detail("wave")
        data = dict(people=source["people"], ratio=1.77, aspect="landscape", view={"width":880, "height":496})
        saved = poses.save(dict(name="imported", **data))
        self.assertEqual(saved["ratio"], 1.77)
        changed, _ = pose_actions.adjust(saved, 1, {"left_hand":"higher"}, {})
        self.assertEqual(changed["ratio"], 1.77)
        revised = poses.save(dict(name="imported", revision=saved["revision"], **changed))
        self.assertEqual(poses.detail(revised["id"])["ratio"], 1.77)
        wide = render.render(revised["id"], 880, 496)
        altered = render.render(revised["id"], 880, 496, draft={**changed, "ratio":1.33})
        self.assertNotEqual(wide["image"], altered["image"])
        for bad in (0, True, 17, -1, None, float("nan"), "wide"):
            with self.assertRaises(ValueError):
                poses.skeleton(dict(data, ratio=bad))

    def test_editable_round_trip_conflict_and_atomic_update(self):
        draft = poses.detail("wave")
        draft.update(hidden=[[4, 7]], view=dict(offset_x=.1, scale=.9, width=384, height=512, flip=True))
        args = {key: draft[key] for key in ("people", "view", "hidden", "aspect")}
        saved = poses.save(dict(name="copy", **args))
        self.assertTrue(saved["editable"])
        self.assertEqual(poses.detail("user:copy"), saved)
        self.assertEqual(saved["people"][0][7], draft["people"][0][7])
        a = render.render("wave", 384, 512, draft=draft)
        b = render.render("user:copy", 384, 512)
        def pixels(row):
            with Image.open(self.root / "input" / row["image"]) as image:
                return image.tobytes()
        self.assertEqual(pixels(a), pixels(b))
        draft["hidden"] = [[]]
        self.assertNotEqual(pixels(a), pixels(render.render("wave", 384, 512, draft=draft)))
        change = dict(name="copy", revision=saved["revision"], people=saved["people"], hidden=[[]])
        with mock.patch.object(poses, "atomic_write_json", side_effect=OSError), self.assertRaises(OSError):
            poses.save(change)
        self.assertEqual(poses.detail("user:copy"), saved)
        self.assertNotEqual(poses.save(change)["revision"], saved["revision"])
        with self.assertRaises(FileExistsError):
            poses.save(change)
        png = poses.save(dict(name="flat", image=a["image"]))
        self.assertFalse(poses.detail(png["id"])["editable"])
        self.assertNotIn("png", poses.detail(png["id"]))
        with self.assertRaises(FileExistsError):
            poses.save({**change, "name": "flat"})
        for bad in ({"hidden": [[18]]}, {"hidden": [[]]*2}, {"view": {"offset_x": .8}},
                    {"view": {"maximum": 32000}}, {"hidden": [list(range(18))]}):
            with self.assertRaises(ValueError):
                render.render("wave", draft={**args, **bad})

    def test_the_build_of_its_people_is_kept_with_a_pose(self):
        build = [{"leg": 1.25, "shoulders": .82, "hips": 1.35}]
        pose = {key: value for key, value in poses.detail("relaxed").items() if key in ("people", "hidden", "view")}
        saved = poses.save({"name": "built", **pose, "build": build})
        self.assertEqual(poses.detail(saved["id"])["build"], build)
        listed = next(row for row in poses.listing(figures=True)["items"] if row["id"] == saved["id"])
        self.assertEqual(listed["figure"]["build"], build)
        image = render.render("relaxed", 832, 1216, draft={**pose, "build": build})["image"]
        self.assertEqual(render.placed(image)["build"], build)
        self.assertNotIn("build", render.placed(render.render("relaxed", 832, 1216)["image"]))
        # Changed without one: gone, as anything else left out.
        self.assertNotIn("build", poses.save({"name": "built", **pose, "revision": saved["revision"]}))
        small = [{**build[0], "head": 1.7, "size": .8}]  # what came later is kept too
        self.assertEqual(poses.detail(poses.save({"name": "small", **pose, "build": small})["id"])["build"], small)
        for wrong in ([], [None, None], ["girl"], [{"leg": 1.2}], [{**build[0], "head": 9}], [{**build[0], "neck": 1}], [{**build[0], "leg": 9}], [{**build[0], "leg": True}], {"leg": 1}):
            with self.subTest(wrong=wrong), self.assertRaises(ValueError):
                poses.save({"name": "wrong", **pose, "build": wrong or [1]})

    def test_a_placed_skeleton_gives_its_pose_back(self):
        """What is on the canvas can be changed again: the same picture comes out of what is read back."""
        def again(row):
            pose = render.placed(row["image"])
            data = {**pose, "id": None}
            for key in ("width", "height"):
                self.assertEqual(pose["view"][key], row[key])
            return pose, data
        draft = {**poses.detail("companions"), "hidden": [[4], []]}
        view = dict(flip=True, scale=.8, offset_x=.1, offset_y=-.05)
        row = render.render("companions", 640, 512, draft=draft, **view)
        pose, _ = again(row)
        self.assertEqual((pose["id"], pose["aspect"], pose["hidden"]), ("companions", "landscape", [[4], []]))
        self.assertEqual({k: pose["view"][k] for k in view}, view)
        self.assertEqual(render.render(pose["id"], draft=pose, **pose["view"])["image"], row["image"])
        # The user's own pose, then gone from the library: the skeleton is still there, only its entry is not.
        saved = poses.save(dict(name="mine", people=draft["people"], aspect="landscape", ratio=1.4))
        mine = render.render("user:mine", 512, 512)
        self.assertEqual(render.placed(mine["image"])["id"], "user:mine")
        poses.locate(saved["id"]).unlink()
        pose, _ = again(mine)
        self.assertEqual((pose["id"], pose["ratio"], pose["people"]), (None, 1.4, saved["people"]))
        # A picture of the library: only how it lies can be changed.
        poses.save(dict(name="flat", image=mine["image"]))
        flat = render.render("user:flat", 512, 640, scale=.7)
        pose = render.placed(flat["image"])
        self.assertEqual((sorted(pose), pose["view"]["scale"]), (["id", "view"], .7))
        poses.locate("user:flat").unlink()
        with self.assertRaises(FileNotFoundError):
            render.placed(flat["image"])
        for bad in (None, "../amb_pose_" + "0" * 32 + ".png", "photo.png", "amb_depth_" + "0" * 32 + ".png"):
            with self.assertRaises(ValueError):
                render.placed(bad)
        with self.assertRaises(FileNotFoundError):
            render.placed("amb_pose_" + "0" * 32 + ".png")

    def test_a_skeleton_placed_before_is_read_by_its_colors(self):
        def plain(pose_id, name, **view):
            pic = render.draw(poses.read(pose_id), 832, 1216, **view)
            pic.save(self.root / "input" / f"amb_pose_{name * 32}.png")
            return render.placed(f"amb_pose_{name * 32}.png")
        pose = plain("wave", "a", scale=.9)
        self.assertIsNone(pose["id"])
        [person] = pose["people"]
        box = render.frame(2 / 3, 832, 1216, .9, 0)
        for joint, (found, known) in enumerate(zip(person, poses.BUILTINS["wave"]["people"][0])):
            self.assertEqual(found is None, known is None)
            if found:
                self.assertLess(math.hypot(found[0] * 832 - box[2] - known[0] * box[0], found[1] * 1216 - box[3] - known[1] * box[1]), 9, joint)
        with self.assertRaises(ValueError):
            plain("companions", "b")
        Image.new("RGB", (64, 64)).save(self.root / "input" / ("amb_pose_" + "c" * 32 + ".png"))
        with self.assertRaises(ValueError):
            render.placed("amb_pose_" + "c" * 32 + ".png")

    def test_a_pose_read_back_is_checked_like_any_other(self):
        def crafted(value):
            info = PngImagePlugin.PngInfo()
            info.add_text(render.PLACED, value if isinstance(value, str) else json.dumps(value))
            Image.new("RGB", (64, 64)).save(self.root / "input" / ("amb_pose_" + "d" * 32 + ".png"), pnginfo=info)
            return render.placed("amb_pose_" + "d" * 32 + ".png")
        people = poses.detail("wave")["people"]
        self.assertIsNone(crafted({"id": "../../x", "people": people, "aspect": "portrait"})["id"])
        self.assertIsNone(crafted({"id": "depth:x", "people": people})["id"])
        for bad in ("[1]", "{", {"id": "wave", "people": [[1]]}, {"id": "wave", "people": people, "aspect": "wide"},
                    {"id": "wave", "people": people, "view": {"path": "x"}}):
            with self.assertRaises(ValueError):
                crafted(bad)

    def test_a_new_skeleton_starts_from_a_figure_in_no_list(self):
        blank = poses.detail("blank")
        self.assertTrue(blank["editable"])
        self.assertNotIn("blank", [row["id"] for row in poses.listing()["items"]])
        poses.validate_people(blank["people"])
        row = render.render("blank", 1024, 512, draft=dict(people=blank["people"], ratio=2, aspect="landscape"))
        self.assertEqual(render.placed(row["image"])["ratio"], 2)
        with self.assertRaises(PermissionError):
            poses.delete("blank")

    def test_an_own_pose_is_renamed_with_its_change(self):
        saved = poses.save(dict(name="named", people=poses.detail("wave")["people"], title={"zh": "一", "en": "One"}))
        renamed = poses.save(dict(name="named", revision=saved["revision"], people=saved["people"], title={"zh": "二", "en": "Two"}))
        self.assertEqual(renamed["title"], {"zh": "二", "en": "Two"})
        kept = poses.save(dict(name="named", revision=renamed["revision"], people=saved["people"]))
        self.assertEqual(kept["title"]["en"], "Two")

    def test_a_joint_at_the_edge_is_kept_and_one_far_outside_is_refused(self):
        people = [list(map(list, person)) for person in poses.detail("wave")["people"]]
        people[0][10] = [1.008, .5]
        people[0][13] = [.5, -.01]
        kept = poses.validate_people(people)
        self.assertEqual((list(kept[0][10]), list(kept[0][13])), ([1, .5], [.5, 0]))
        people[0][10] = [1.02, .5]
        with self.assertRaises(ValueError):
            poses.validate_people(people)

    def test_original_figures_and_isotropic_fit(self):
        self.assertEqual(len(poses.BUILTINS), 28)
        for p in poses.BUILTINS.values():
            poses.validate_people(p["people"])
            self.assertTrue(all(p["title"].values()) and all(p["desc"].values()))
        self.assertEqual(len(poses.BUILTINS["companions"]["people"]), 2)
        back = poses.read("back_view")["people"][0]
        self.assertTrue(all(back[i] is None for i in (0, 14, 15, 16, 17)))
        self.assertGreater(back[2][0], back[5][0])
        self.assertGreater(back[8][0], back[11][0])
        left, right = poses.read("holding_hands")["people"]
        self.assertEqual(left[7], right[4])
        ratios = []
        for w, h in ((832, 1216), (1024, 1024), (1216, 832)):
            pic = render.draw(poses.read("relaxed"), w, h)
            x, y, right, bottom = pic.getbbox()
            ratios.append((right-x)/(bottom-y))
            self.assertTrue(0 < x < right < w and 0 < y < bottom < h)
        self.assertLess(max(ratios)-min(ratios), .004)

    def test_left_right_colors_and_cache(self):
        pose = poses.read("wave")
        x, y = pose["people"][0][7]
        w,h = 256,384
        for flip, index in ((False, 7), (True, 4)):
            raw = render.preview("wave", w, h, flip)
            self.assertIs(raw, render.preview("wave", w, h, flip))
            with Image.open(io.BytesIO(raw)) as pic:
                self.assertEqual(pic.getpixel((int((1-x if flip else x)*w),int(y*h))),render.COLORS[index])
        for fields in ({"width": True}, {"width": 99999}, {"scale": float("nan")}, {"offset_y": -.31}, {"flip": 1}):
            with self.assertRaises(ValueError):
                render.render("wave", **fields)

    def test_storage_png_json_and_collisions(self):
        raster = render.render("wave", 256,384)
        self.assertRegex(raster["image"], r"^amb_pose_[0-9a-f]{32}\.png$", "the top of input, where LoadImage lists it")
        self.assertTrue((Path(render.folder_paths.get_input_directory()) / raster["image"]).is_file())
        self.assertEqual(render.render("wave", 256,384)["image"], raster["image"], "the same settings, the same file")
        saved = poses.save({"name":"sample", "image":raster["image"], "title":{"zh":"挥手"}})
        self.assertEqual(saved["title"]["zh"], "挥手")
        png = poses.read(saved["id"])
        self.assertEqual(render.draw(png,256,384,True).getpixel((int(.23*256),int(.12*384))),render.COLORS[4])
        with self.assertRaises(FileExistsError):
            poses.save({"name":"sample","people":poses.read("wave")["people"]})
        poses.save({"name":"custom","people":poses.read("wave")["people"]})
        self.assertEqual(len(poses.listing()["items"]),30)
        with mock.patch.object(poses.trash, "move_to_trash", side_effect=lambda path: Path(path).unlink()):
            self.assertTrue(poses.delete("user:sample")["deleted"])
        self.assertTrue(poses.locate("user:custom").exists())
        with self.assertRaises(PermissionError):
            poses.delete("wave")
        for bad in ("../x", "C:drive", "nul", "a/b"):
            with self.assertRaises(ValueError):
                poses.save({"name":bad, "people":[]})
        for bad in ("../other.png", "/abs.png", "C:/abs.png"):
            with self.assertRaises(ValueError):
                poses.save({"name":"new", "image":bad})
        with self.assertRaises(ValueError):
            poses.save({"name":"new","people":[[[2,0]]*18]})

    def test_detached_module_explicit_file_and_internal_links_only(self):
        model = "custom-openpose-xl.safetensors"
        (self.models/model).write_bytes(b"manual")
        files = [path.name for path in self.models.iterdir()] + ["../bad.safetensors", "missing.safetensors"]
        info = {
            "ControlNetLoader":{"input":{"required":{"control_net_name":[files]}}},
            "AnimaLLLiteApply_sdscripts":{"input":{"required":{"lllite_name":[files]}}},
            "SetUnionControlNetType":{},
        }
        with mock.patch.object(pose_routes, "control_info", return_value=info), \
                mock.patch.object(reference_blocks, "turned_off", return_value=set()):
            rows = pose_routes.module({"list": True})["choices"]
            self.assertEqual(len(rows), 5)
            self.assertEqual(sum(row["verified"] for row in rows), 4)
            self.assertFalse(any((self.root / "input").iterdir()))
            for row in rows:
                result = pose_routes.module({"key":row["key"], "id":"wave", "width":144, "height":256})
                nodes = result["nodes"]
                self.assertEqual(len(nodes), {"control":3, "union":4, "anima":2}[row["kind"]])
                self.assertEqual(nodes["reference"]["inputs"]["image"],result["image"])
                self.assertIn(row["model"],json.dumps(nodes))
                self.assertNotIn("$",json.dumps(nodes))
                for spec in nodes.values():
                    self.assertEqual(set(spec), {"class_type", "inputs"})
                    for value in spec["inputs"].values():
                        if isinstance(value,list):
                            self.assertIn(value[0],nodes)
                if row["kind"] == "union":
                    self.assertEqual(nodes["union_type"]["inputs"]["type"], "openpose")
                self.assertFalse({"model","positive","negative","vae"} & nodes["steer"]["inputs"].keys())
            missing = next(row for row in rows if row["model"] == model)
            (self.models/model).unlink()
            del info["SetUnionControlNetType"]
            self.assertNotIn("union", [c["kind"] for c in pose_routes.module({"list":True})["choices"]])
            with mock.patch.object(render, "render", side_effect=AssertionError):
                for key in (missing["key"], model, "../x", None):
                    self.assertEqual(pose_routes.module({"key":key})["reason"],"module_missing")

    def test_direct_block_families_and_mcp(self):
        def info(control):
            return {"ControlNetLoader":{"input":{"required":{"control_net_name":[[control]]}}},
                    "SetUnionControlNetType":{}, "AnimaLLLiteApply_sdscripts":{
                        "input":{"required":{"lllite_name":[["anima-lllite-pose.safetensors"]]}}}}
        def group(base, control):
            return reference_blocks.nodes_of("control_pose_preset", info(control), "amb_poses/a.png", lambda: base)
        for base, model in (("SDXL","sdxl-openpose.safetensors"),("SDXL","sdxl-union-promax.safetensors"),
                            ("SD 1.5","verified.safetensors"), ("Anima","anima-lllite-pose.safetensors")):
            nodes = group(base, model)
            self.assertEqual(nodes["steer"]["inputs"]["image"], ["reference",0])
            self.assertNotIn("DWPreprocessor", [n["class_type"] for n in nodes.values()])
            if "union" in model:
                self.assertEqual(nodes["union_type"]["inputs"]["type"],"openpose")
                self.assertEqual(nodes["steer"]["inputs"]["control_net"],["union_type",0])
            if base == "Anima":
                self.assertEqual(nodes["steer"]["inputs"]["lllite_name"],model)
        wrong = info("sdxl-openpose.safetensors")
        wrong["AnimaLLLiteApply_sdscripts"]["input"]["required"]["lllite_name"] = [["sdxl-lllite-pose.safetensors"]]
        with self.assertRaises(reference_blocks.MissingModel):
            reference_blocks.nodes_of("control_pose_preset", wrong, "pose.png", lambda: "Anima")
        for base in ("Flux.1", "", "Unknown"):
            with self.assertRaises(reference_blocks.BlockError):
                group(base,"sdxl-openpose.safetensors")
        with mock.patch.object(mcp_canvas_edit,"object_info",return_value=info("sdxl-openpose.safetensors")), \
                mock.patch.object(pose_wiring,"loader_base",return_value="SDXL"), \
                mock.patch.object(mcp_canvas_edit,"_page",side_effect=[{"model":"a", "loader":"CheckpointLoaderSimple", "ticket":"ok"}, {}]) as page:
            answer = mcp_canvas_edit.add_nodes({}, pose_id="wave")
            self.assertEqual(answer["block"],"control_pose_preset")
            self.assertEqual(page.call_args.args[1]["pose_wire"], {"ticket":"ok", "model":"a", "family":"SDXL"})
            image = page.call_args.args[1]["nodes"]["reference"]["inputs"]["image"]
            self.assertRegex(image, r"^amb_pose_[0-9a-f]{32}\.png$")  # bare name is published on the target widget
            self.assertTrue(poses.folder_paths.exists_annotated_filepath(image))

    def test_the_model_made_for_the_base_goes_first(self):
        from api import pose_modules
        data = b"noob_openpose-fixture"
        (self.models / "z-noob-openpose.safetensors").write_bytes(data)
        files = ["sdxl-openpose.safetensors", "z-noob-openpose.safetensors"]
        info = {"ControlNetLoader": {"input": {"required": {"control_net_name": [files]}}}}
        with mock.patch.dict(reference_blocks.MODELS["noob_openpose"], size=len(data), sha256=hashlib.sha256(data).hexdigest()):
            for base, first in (("Illustrious", files[1]), ("NoobAI", files[1]), ("SDXL 1.0", files[0]), ("Pony", files[0])):
                with self.subTest(base=base):
                    self.assertEqual(pose_wiring.verified_control(info, base), (first, False))
                    self.assertEqual(pose_modules.catalogue(info, "pose", base)[0]["model"], first)
            only = {"ControlNetLoader": {"input": {"required": {"control_net_name": [files[:1]]}}}}
            self.assertEqual(pose_wiring.verified_control(only, "Illustrious"), (files[0], False))

    def test_verified_wiring_only(self):
        mock_info = lambda file: {"ControlNetLoader":{"input":{"required":{"control_net_name":[[file]]}}}}
        bad = "openpose-sdxl.safetensors"
        (self.models / bad).write_bytes(b"?" * (self.models / "sdxl-openpose.safetensors").stat().st_size)
        for file, base in [(bad, "SDXL"), ("verified.safetensors", "SDXL"),
                           ("sdxl-openpose.safetensors", "SD 1.5"), ("verified.safetensors", "SD 1.4"),
                           ("sdxl-openpose.safetensors", "SDXL Refiner")]:
            with self.assertRaises(reference_blocks.BlockError):
                pose_wiring.verified_control(mock_info(file), base)
        with mock.patch.object(pose_wiring.model_match, "full_path", return_value="fixture"), \
                mock.patch.object(pose_wiring.model_heads, "inspect") as head, \
                mock.patch.object(pose_wiring.model_advice, "base_of", return_value="SDXL"):
            head.return_value = dict(base="SDXL", kind="checkpoints", sure=True, format="safetensors")
            self.assertEqual(pose_wiring.loader_base("file", "CheckpointLoaderSimple"), "SDXL")
            self.assertFalse(pose_wiring.loader_base("file", "UNETLoader"))
            head.return_value["sure"] = False
            self.assertFalse(pose_wiring.loader_base("file", "CheckpointLoaderSimple"))
            head.return_value.update(sure=True, base="SD 1.5")
            self.assertFalse(pose_wiring.loader_base("file", "CheckpointLoaderSimple"))
        with mock.patch.object(mcp_canvas_edit, "_page", return_value={"model":"x"}) as page, \
                mock.patch.object(mcp_canvas_edit, "object_info", return_value=mock_info("verified.safetensors")), \
                mock.patch.object(render, "render_for_canvas") as renderer:
            with self.assertRaisesRegex(mcp_canvas_edit.ToolError, "fresh canvas"):
                mcp_canvas_edit.add_nodes({}, pose_id="wave")
            self.assertEqual(page.call_count, 1)
            renderer.assert_not_called()

    def test_mcp_canvas_pose_size_overrides_and_aspect(self):
        info = {"ControlNetLoader": {"input": {"required": {"control_net_name": [["sdxl-openpose.safetensors"]]}}}}
        def place(pose_id, line, **params):
            def bridge(action, data, **kwargs):
                if action == "block_model":
                    self.assertEqual(data, {"near_node_id": 19, "pose": True})
                    return {"model": "model.safetensors", "loader":"CheckpointLoaderSimple", "ticket":"ok", **line}
                image = self.root / "input" / data["nodes"]["reference"]["inputs"]["image"]
                with Image.open(image) as pic:
                    return {"size": pic.size, "pixels": pic.tobytes()}
            with mock.patch.object(mcp_canvas_edit, "object_info", return_value=info), \
                    mock.patch.object(pose_wiring, "loader_base", return_value="SDXL"), \
                    mock.patch.object(mcp_canvas_edit, "_page", side_effect=bridge) as page:
                result = mcp_canvas_edit.add_nodes({}, pose_id=pose_id, near_node_id=19, **params)
                self.assertEqual([c.args[0] for c in page.call_args_list], ["block_model", "add_nodes"])
                return result
        landscape = {"width": 1152, "height": 640}
        self.assertEqual(place("wave", landscape)["size"], (1152, 640))
        for aspect, expected in (("portrait", (832, 1216)), ("landscape", (1216, 832)), ("square", (1024, 1024))):
            preset = next(p["id"] for p in poses.BUILTINS.values() if p["aspect"] == aspect)
            self.assertEqual(place(preset, {"width": 512, "height": True})["size"], expected)
        self.assertEqual(place("wave", landscape, pose_options={"width": 320})["size"], (320, 640))
        options = dict(width=120, height=160, flip=True, scale=0.8, offset_y=0.2)
        actual = place("wave", landscape, pose_options=options)
        self.assertEqual(actual["pixels"], render.draw(poses.read("wave"), **options).tobytes())
        for bad in (None, [], {"maximum": 8192}, {"width": True}, {"height": 4097},
                    {"flip": 1}, {"scale": 1.6}, {"offset_y": -0.4}):
            with self.subTest(options=bad), self.assertRaises(mcp_canvas_edit.ToolError):
                place("wave", landscape, pose_options=bad)
        with self.assertRaisesRegex(mcp_canvas_edit.ToolError, "requires pose_id"):
            mcp_canvas_edit.add_nodes({}, plan=[], pose_options={})

    def test_load_image_value_marks_only_subfolder_pictures(self):
        self.assertEqual(render.load_image_value("amb_pose_ab.png"), "amb_pose_ab.png")
        self.assertEqual(render.load_image_value("amb_poses/x.png"), "amb_poses/x.png [input]")

    def test_render_waits_for_store_switch_before_checking_sandbox(self):
        attempted = threading.Event()
        gate = threading.Lock()

        class Gate:
            def __enter__(self):
                attempted.set()
                gate.acquire()

            def __exit__(self, *_):
                gate.release()

        with mock.patch.object(render.sandbox, "store_switch_lock", Gate()), \
                mock.patch.object(render.sandbox, "_on", [False]), ThreadPoolExecutor(1) as worker:
            with gate:
                future = worker.submit(render.render_for_canvas, "wave", {}, {})
                self.assertTrue(attempted.wait(2))
                render.sandbox._on[0] = True
            with self.assertRaises(PermissionError):
                future.result(timeout=2)
        self.assertEqual(list((self.root / "input").iterdir()), [])

    def test_route_file_errors_do_not_disclose_paths(self):
        for error, status in ((PermissionError(13, "denied", str(self.root)), 403),
                              (FileExistsError(17, "exists", str(self.root)), 409),
                              (Image.UnidentifiedImageError(f"cannot identify image {self.root}"), 400)):
            response = asyncio.run(pose_routes.handle(mock.Mock(side_effect=error)))
            self.assertEqual(response.status, status)
            self.assertNotIn(str(self.root), json.loads(response.text)["error"])

    def test_registered_http_and_write_guard(self):
        async def exercise():
            app = web.Application(middlewares=[local_guard.local_only_middleware])
            pose_routes.register_routes(app)
            async with TestClient(TestServer(app)) as client:
                for method, path in (("post","render"),("post","module"),("post","save"),("delete","wave")):
                    r = await getattr(client, method)("/anomalous/poses/"+path,headers={"X-Forwarded-For":"10.0.0.1"})
                    self.assertEqual(r.status,403)
                r = await client.post("/anomalous/poses/render",json={"id":"wave","width":128,"height":192})
                self.assertEqual((await r.json())["width"],128)
                r = await client.get("/anomalous/poses/preview?id=wave")
                self.assertEqual(r.content_type,"image/png")
                self.assertEqual((await client.get("/anomalous/poses/preview?id=../escape")).status,400)
                self.assertEqual((await client.delete("/anomalous/poses/wave")).status,403)
                with mock.patch.object(pose_routes, "availability", return_value={}):
                    listing = await client.get("/anomalous/poses")
                    items = (await listing.json())["items"]
                    self.assertEqual(len(items), 28)
                    # Every card is drawn on the page from its joints: no picture asked for.
                    wave = next(item for item in items if item["id"] == "wave")
                    self.assertEqual(wave["figure"]["people"], poses.read("wave")["people"])
                save = {"name": "my-wave", "people": poses.read("wave")["people"]}
                created = await client.post("/anomalous/poses/save", json=save)
                self.assertEqual((await created.json())["id"], "user:my-wave")
                self.assertEqual((await client.post("/anomalous/poses/save", json=save)).status, 409)
        with mock.patch.object(local_guard, "REMOTE_CHANGES", False):
            asyncio.run(exercise())

    def test_block_route_checks_models_then_renders(self):
        def info(control, lllite="anima-lllite-pose.safetensors"):
            return {"ControlNetLoader": {"input": {"required": {"control_net_name": [[control] if control else []]}}},
                    "SetUnionControlNetType": {}, "AnimaLLLiteApply_sdscripts": {
                        "input": {"required": {"lllite_name": [[lllite] if lllite else []]}}}}

        async def exercise():
            app = web.Application(middlewares=[local_guard.local_only_middleware])
            pose_routes.register_routes(app)
            async with TestClient(TestServer(app)) as client:
                async def block(control, body, lllite="anima-lllite-pose.safetensors"):
                    with mock.patch.object(pose_routes, "control_info", return_value=info(control, lllite)):
                        r = await client.post("/anomalous/poses/block", json=body)
                        return r.status, await r.json()
                ask = {"id": "wave", "width": 832, "height": 1216, "flip": True, "main_base": "SDXL"}
                with mock.patch.object(render, "render") as renderer:
                    status, checked = await block("sdxl-openpose.safetensors", {**ask, "check":True})
                    self.assertEqual((status, checked["family"]), (200, "SDXL"))
                    renderer.assert_not_called()
                status, data = await block("sdxl-openpose.safetensors", ask)
                self.assertEqual(status, 200)
                self.assertEqual((data["width"], data["height"]), (832, 1216))
                image = data["nodes"]["reference"]["inputs"]["image"]
                self.assertEqual(image, data["image"])
                self.assertTrue(poses.folder_paths.exists_annotated_filepath(image))
                self.assertEqual(data["nodes"]["controlnet"]["inputs"]["control_net_name"], "sdxl-openpose.safetensors")
                self.assertIn("after", data)
                own = "custom-openpose-xl.safetensors"  # the library's pick wires that very model
                (self.models / own).write_bytes(b"manual")
                with mock.patch.object(pose_routes, "control_info", return_value=info(own)):
                    key = next(row["key"] for row in pose_routes.module({"list": True})["choices"] if row["model"] == own)
                status, data = await block(own, {**ask, "key": key})
                self.assertEqual((status, data["nodes"]["controlnet"]["inputs"]["control_net_name"]), (200, own))
                status, data = await block(own, {**ask, "key": key, "main_base": "SD 1.5"})
                self.assertEqual((status, data["reason"]), (409, "module_family"))
                status, data = await block(own, {**ask, "key": own})
                self.assertEqual((status, data["reason"]), (409, "module_missing"))
                (self.models / own).unlink()
                status, data = await block("sdxl-union-promax.safetensors", ask)
                self.assertEqual(data["nodes"]["union_type"]["inputs"]["type"], "openpose")
                status, data = await block(None, {**ask, "main_base": "Anima"})
                self.assertEqual(data["nodes"]["steer"]["inputs"]["lllite_name"], "anima-lllite-pose.safetensors")
                with mock.patch.object(pose_routes.model_advice, "_main_base", return_value="SDXL") as base:
                    status, data = await block("sdxl-openpose.safetensors", {**ask, "main_base": "sdxl/model.safetensors"})
                    self.assertEqual(status, 200)
                    base.assert_called_once_with("sdxl/model.safetensors")
                before = sorted((self.root / "input").rglob("*.png"))
                status, data = await block(None, ask)
                self.assertEqual((status, data["reason"], data["family"]), (409, "missing_model", "SDXL"))
                status, data = await block(None, {**ask, "main_base": "Anima"}, lllite=None)
                self.assertEqual((status, data["reason"]), (409, "missing_model"))
                status, data = await block("sdxl-openpose.safetensors", {**ask, "main_base": ""})
                self.assertEqual((status, data["reason"]), (409, "unknown_base"))
                self.assertEqual(sorted((self.root / "input").rglob("*.png")), before)  # refused: nothing rendered
                for bad in ({"width": 9}, {"scale": 3}, {"main_base": 5}, {"main_base": "../model.safetensors"},
                            {"main_base": "/private/model.safetensors"}, {"main_base": "C:/model.safetensors"}):
                    self.assertEqual((await block("sdxl-openpose.safetensors", {**ask, **bad}))[0], 400)
                self.assertEqual((await block("sdxl-openpose.safetensors", {**ask, "id": "user:none"}))[0], 404)
                with mock.patch.object(render.sandbox, "is_on", return_value=True):
                    self.assertEqual((await block("sdxl-openpose.safetensors", ask))[0], 403)
                r = await client.post("/anomalous/poses/block", json=ask, headers={"X-Forwarded-For": "10.0.0.1"})
                self.assertEqual(r.status, 403)
        with mock.patch.object(local_guard, "REMOTE_CHANGES", False):
            asyncio.run(exercise())
