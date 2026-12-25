"""Home's shelf (api/shelf.py): how many of each thing the user has gathered and the latest few with a cover; what the
user covers stays off it, and one store that cannot be read leaves the others."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import gallery_routes, media_veils, pose_presets, shelf, usage_ledger  # noqa: E402


class ShelfTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.models = self.root / "checkpoints"
        self.used = {}
        for name in ("user", "input", "output", "temp", "checkpoints"):
            (self.root / name).mkdir()
        for name in ("user", "output"):
            self.patch(shelf.folder_paths, "get_" + name + "_directory", return_value=str(self.root / name))
        self.patch(shelf.folder_paths, "get_folder_paths", return_value=[str(self.models)])
        self.patch(shelf, "get_active_model_roots", return_value=[{"type": "checkpoints", "path_idx": 0, "base_dir": str(self.models)}] * 2)
        self.patch(usage_ledger, "read", side_effect=lambda: {"models": self.used})
        gallery_routes._invalidate_gallery_snapshot()
        self.addCleanup(gallery_routes._invalidate_gallery_snapshot)

    def patch(self, owner, name, **how):
        patcher = mock.patch.object(owner, name, **how)
        patcher.start()
        self.addCleanup(patcher.stop)

    def picture(self, path, when, **how):
        path.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (32, 48), "white").save(path, **how)
        os.utime(path, (when, when))

    def test_nothing_gathered_yet(self):
        self.assertEqual(shelf.shelf(), {kind: {"count": 0, "items": []} for kind in shelf.KINDS})

    def test_drafts_and_poses_are_the_users_own_newest_first(self):
        for name, prefix, when in (("park", "draft", 100), ("deep", "depth", 300), ("wave", "user", 200)):
            self.picture(pose_presets.library(prefix) / f"{name}.png", when)
        found = shelf.controls()
        self.assertEqual([found["count"], [item["id"] for item in found["items"]]], [3, ["depth:deep", "user:wave", "draft:park"]])
        (pose_presets.library("draft") / "torn.png").write_bytes(b"not a picture")
        self.assertEqual([item["id"] for item in shelf.controls()["items"]], ["depth:deep", "user:wave", "draft:park"], "one it cannot read has no cover")

    def test_models_last_drawn_with_first_those_covered_by_hand_left_out(self):
        for name in ("a", "b", "sub/c", "bare"):
            path = self.models / f"{name}.safetensors"
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(b"x")
            if name != "bare":
                self.picture(path.with_suffix(".png"), 100)
        self.used = {"sub/c.safetensors": [50, 1], "b.safetensors": [90, 2], "bare.safetensors": [99, 9]}
        names = lambda: [item["filename"] for item in shelf.models()["items"]]  # noqa: E731
        self.assertEqual(shelf.models()["count"], 4, "a folder listed twice counts once")
        self.assertEqual(names(), ["b.safetensors", "c.safetensors", "a.safetensors"])
        self.assertNotIn(str(self.root), json.dumps(shelf.models()), "no path of this computer")
        self.patch(media_veils, "model_veil", side_effect=lambda _type, _root, path, *_: "blur" if path.endswith("b.safetensors") else "")
        self.assertEqual(names(), ["c.safetensors", "a.safetensors"])

    def test_workflows_and_pictures(self):
        folder = Path(shelf.recipe_store.get_recipes_dir())
        for index in range(6):
            path = folder / f"recipe_{index}.json"
            path.write_text(json.dumps({"name": f"w{index}", "workflow": {"nodes": []}, "thumbnail": None}), encoding="utf-8")
            os.utime(path, (100 + index, 100 + index))
            self.picture(self.root / "output" / f"out{index}.png", 100 + index)
        found = shelf.workflows()
        self.assertEqual([found["count"], [item["data"]["name"] for item in found["items"]]], [6, ["w5", "w4", "w3", "w2"]])
        self.assertNotIn("workflow", found["items"][0]["data"])
        found = shelf.pictures()
        self.assertEqual([found["count"], [item["filename"] for item in found["items"]]], [6, ["out5.png", "out4.png", "out3.png", "out2.png"]])

    def test_one_store_that_cannot_be_read(self):
        with mock.patch.dict(shelf.KINDS, {"combos": mock.Mock(side_effect=OSError("gone"))}), self.assertLogs(shelf.__name__, "WARNING"):
            found = shelf.shelf()
        self.assertIsNone(found["combos"])
        self.assertEqual(found["models"], {"count": 0, "items": []})


if __name__ == "__main__":
    unittest.main()
