"""Depth maps in the control library: kept beside the poses, drawn and wired the same checked way."""
import hashlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from api import ai_privacy, mcp_canvas_edit, mcp_poses, notebooks, pose_presets as poses, pose_render as render, pose_routes, pose_wiring, reference_blocks


class DepthLibraryTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.models = self.root / "models"
        self.models.mkdir()
        self.patch(mock.patch.dict(poses.folder_paths.folder_names_and_paths, {"controlnet": ([str(self.models)], {".safetensors"})}, clear=True))
        for name in ("user", "input", "output", "temp"):
            (self.root / name).mkdir()
            self.patch(mock.patch.object(poses.folder_paths, "get_" + name + "_directory", return_value=str(self.root / name)))
        for key, filename in (("xinsir_depth_sdxl", "xl-depth.safetensors"), ("union_promax_sdxl", "xl-union.safetensors"),
                              ("anima_lllite_depth", "anima-lllite-depth.safetensors"), ("thibauld_openpose_sdxl", "xl-openpose.safetensors")):
            data = (key + "-fixture").encode()
            (self.models / filename).write_bytes(data)
            self.patch(mock.patch.dict(reference_blocks.MODELS[key], size=len(data), sha256=hashlib.sha256(data).hexdigest()))
        self.patch(mock.patch.object(reference_blocks, "turned_off", return_value=set()))

    def patch(self, patcher):
        patcher.start()
        self.addCleanup(patcher.stop)

    def info(self, *controls, lllite=("anima-lllite-depth.safetensors",)):
        return {"ControlNetLoader": {"input": {"required": {"control_net_name": [list(controls)]}}}, "SetUnionControlNetType": {},
                "AnimaLLLiteApply_sdscripts": {"input": {"required": {"lllite_name": [list(lllite)]}}}}

    def keep(self, name="room", pic=None, **data):
        (pic or Image.linear_gradient("L").transpose(Image.Transpose.ROTATE_90)).save(self.root / "temp" / "depth.png")
        return poses.save({"name": name, "kind": "depth", "image": "depth.png", "type": "temp", **data})

    def test_a_depth_map_has_its_own_folder_and_list(self):
        saved = self.keep(title={"zh": "房间", "en": "Room"})
        self.assertEqual((saved["id"], saved["kind"], saved["editable"]), ("depth:room", "depth", False))
        self.assertTrue((self.root / "user/anomalous/depths/room.png").is_file())
        self.assertFalse((self.root / "user/anomalous/poses").exists())
        self.assertEqual([row["id"] for row in poses.listing("depth")["items"]], ["depth:room"])
        self.assertNotIn("depth:room", [row["id"] for row in poses.listing()["items"]])
        self.assertEqual(poses.detail("depth:room")["pixels"], [256, 256])
        with self.assertRaises(FileExistsError):
            self.keep()
        for bad in ({"name": "x", "kind": "depth", "people": poses.read("wave")["people"]}, {"name": "x", "kind": "normal", "image": "depth.png"}):
            with self.assertRaises(ValueError):
                poses.save(bad)
        for bad in ("depth:../room", "depths:room", "depth:", "depth:wave/..", None):
            with self.assertRaises((ValueError, FileNotFoundError)):
                poses.locate(bad)
        with mock.patch.object(poses.trash, "move_to_trash", side_effect=lambda path: Path(path).unlink()) as bin_:
            self.assertTrue(poses.delete("depth:room")["deleted"])
            bin_.assert_called_once()
        self.assertEqual(poses.listing("depth")["items"], [])

    def test_sixteen_bit_depth_keeps_its_shades(self):
        wide = Image.new("I;16", (4, 1))
        wide.putdata([0, 16448, 32896, 65535])
        self.keep(pic=wide)
        with Image.open(poses.locate("depth:room")) as kept:
            self.assertEqual([kept.convert("RGB").getpixel((x, 0))[0] for x in range(4)], [0, 64, 128, 255])

    def test_a_flipped_depth_map_is_only_turned_round(self):
        picture = Image.new("RGB", (64, 64), render.COLORS[2])  # a shade that is a joint's color in a skeleton stays as it is
        picture.paste((10, 10, 10), (0, 0, 32, 64))
        self.keep(pic=picture)
        drawn = render.draw(poses.read("depth:room"), 64, 64, flip=True)
        self.assertEqual((drawn.getpixel((8, 8)), drawn.getpixel((56, 8))), (render.COLORS[2], (10, 10, 10)))
        answer = render.render("depth:room", 128, 192)
        self.assertRegex(answer["image"], r"^amb_depth_[0-9a-f]{32}\.png$")
        with Image.open(self.root / "input" / answer["image"]) as made:
            self.assertEqual(made.size, (128, 192))
        with Image.open(io.BytesIO(render.preview("depth:room", 32, 32))) as small:
            self.assertEqual(small.size, (32, 32))
        self.assertEqual(notebooks._pose_picture({"nodes": [{"widgets": [["image", answer["image"]]]}]}), answer["image"])
        with mock.patch.object(render.sandbox, "is_on", return_value=True), self.assertRaises(PermissionError):
            render.render("depth:room", 128, 192)

    def test_only_verified_depth_models_wire_by_themselves(self):
        verify = pose_wiring.verified_control
        self.assertEqual(verify(self.info("xl-openpose.safetensors", "xl-depth.safetensors"), "SDXL", "depth"), ("xl-depth.safetensors", False))
        self.assertEqual(verify(self.info("xl-union.safetensors"), "Illustrious", "depth"), ("xl-union.safetensors", True))
        self.assertEqual(verify(self.info(), "Anima", "depth")[0], "anima-lllite-depth.safetensors")
        (self.models / "depth-sdxl.safetensors").write_bytes(b"not it")
        for info, base in ((self.info("depth-sdxl.safetensors"), "SDXL"), (self.info("xl-openpose.safetensors"), "SDXL"),
                           (self.info("xl-depth.safetensors"), "SD 1.5"), (self.info("xl-depth.safetensors"), "Flux.1 D")):
            with self.subTest(base=base), self.assertRaises(reference_blocks.BlockError):
                verify(info, base, "depth")
        self.assertEqual(verify(self.info("xl-depth.safetensors", "xl-openpose.safetensors"), "SDXL")[0], "xl-openpose.safetensors")

    def test_the_routes_build_the_depth_block_and_group(self):
        self.keep()
        info = self.info("xl-depth.safetensors", "xl-union.safetensors", "xl-openpose.safetensors")
        with mock.patch.object(pose_routes, "control_info", return_value=info):
            listed = pose_routes.listing("depth")
            self.assertEqual({key: row["available"] for key, row in listed["control"].items()}, {"SDXL": True, "SD 1.5": False, "Anima": True})
            block = pose_routes.block({"id": "depth:room", "main_base": "SDXL", "width": 256, "height": 256})
            self.assertEqual(block["nodes"]["controlnet"]["inputs"]["control_net_name"], "xl-depth.safetensors")
            self.assertEqual(block["nodes"]["reference"]["inputs"]["image"], block["image"])
            steer = block["nodes"]["steer"]["inputs"]
            self.assertEqual((steer["strength"], steer["start_percent"], steer["end_percent"]), (0.7, 0, 0.7))
            refused = pose_routes.block({"id": "depth:room", "main_base": "SD 1.5"})
            self.assertEqual((refused["reason"], refused["family"]), ("missing_model", "SD 1.5"))
            rows = pose_routes.module({"list": True, "kind": "depth"})["choices"]
            self.assertEqual({(row["model"], row["kind"], row["verified"]) for row in rows},
                             {("xl-depth.safetensors", "control", True), ("xl-union.safetensors", "union", True),
                              ("anima-lllite-depth.safetensors", "anima", True)})
            for row in rows:
                made = pose_routes.module({"key": row["key"], "id": "depth:room", "width": 64, "height": 64})["nodes"]
                self.assertIn(row["model"], json.dumps(made))
                if row["kind"] == "union":
                    self.assertEqual(made["union_type"]["inputs"]["type"], "depth")
            self.assertEqual(pose_routes.module({"key": rows[0]["key"], "id": "wave"})["reason"], "module_missing", "a depth model is no pose model")
            with self.assertRaises(ValueError):
                pose_routes.listing("normal")

    def test_an_ai_places_a_depth_map_unless_it_is_hidden_or_the_task_private(self):
        self.patch(mock.patch.object(ai_privacy, "applies", return_value=False))  # whatever task another test left active
        self.keep()
        self.keep("secret", veil="hide")
        self.assertEqual(next(row for row in poses.listing("depth")["items"] if row["id"] == "depth:secret")["veil"], "hide")
        found = mcp_poses.guide(False)
        self.assertEqual(list(found["depth_maps"]), ["depth:room"])
        self.assertIn("depth control", found["pose_options"]["frame"])
        self.assertEqual((mcp_poses.guide(False, "room")["poses"], list(mcp_poses.guide(False, "room")["depth_maps"])), ([], ["depth:room"]))
        self.assertNotIn("depth_maps", mcp_poses.guide(True))
        line = {"model": "a", "loader": "CheckpointLoaderSimple", "ticket": "ok", "width": 128, "height": 128}
        with mock.patch.object(mcp_canvas_edit, "object_info", return_value=self.info("xl-depth.safetensors")), \
                mock.patch.object(pose_wiring, "loader_base", return_value="SDXL"), \
                mock.patch.object(mcp_canvas_edit, "_page", side_effect=lambda action, data, **_: line if action == "block_model" else {}) as page:
            answer = mcp_canvas_edit.add_nodes({}, pose_id="depth:room")
            self.assertEqual(answer["block"], "control_depth_preset")
            self.assertEqual(page.call_args.args[1]["pose_wire"], {"ticket": "ok", "model": "a", "family": "SDXL", "kind": "depth"})
            with self.assertRaisesRegex(mcp_canvas_edit.ToolError, "follow/preset"):
                mcp_canvas_edit.add_nodes({}, pose_id="depth:room", block="control_pose_preset")
            with self.assertRaisesRegex(mcp_canvas_edit.ToolError, "Unknown"):
                mcp_canvas_edit.add_nodes({}, pose_id="depth:secret", pose_options={"to": "image"})
            with mock.patch.object(ai_privacy, "applies", return_value=True), self.assertRaisesRegex(mcp_canvas_edit.ToolError, "Private tasks"):
                mcp_canvas_edit.add_nodes({}, pose_id="depth:room")


if __name__ == "__main__":
    unittest.main()
