"""Semantic poses, guarded MCP destinations and approval without a canvas."""
import json
import math
import os
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path
from unittest import mock

from api import ai_gates, ai_privacy, mcp_canvas_edit, mcp_poses, mcp_task_tools
from api import pose_actions, pose_presets as presets, pose_render
from api.mcp_tools import ToolError


class PoseActionTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for name in ("user", "input"):
            patch = mock.patch.object(presets.folder_paths, "get_" + name + "_directory", return_value=str(self.root/name))
            patch.start()
            self.addCleanup(patch.stop)
        self.private = self.enterContext(mock.patch.object(ai_privacy, "applies", return_value=False))
        self.enterContext(mock.patch.object(ai_gates, "policies", return_value={"files": "ask", "canvas": "never"}))
        self.ctx = {"task": "test"}

    def test_joint_lengths_and_mirror(self):
        def lengths(p, aspect):
            def distance(a, b):
                return math.hypot(aspect*(a[0]-b[0]), a[1]-b[1])
            return [distance(p[a], p[b]) for a, b in pose_render.LIMBS if p[a] and p[b]]
        source = presets.detail("wave")
        before = deepcopy(source)
        for flip in (True, False):
            pose, limited = pose_actions.adjust(source, 1, {"left_hand": "higher", "head": "tilt_left"}, {"flip": flip})
            p = pose["people"][0]
            original = source["people"][0]
            self.assertLess(p[4 if flip else 7][1], original[4 if flip else 7][1])
            self.assertEqual(p[7 if flip else 4], original[7 if flip else 4])
            for a, b in zip(lengths(p, 2/3), lengths(original, 2/3)):
                self.assertAlmostEqual(a, b)
        self.assertEqual(before, source)
        self.assertEqual(presets.detail("wave"), source)

    def test_vocabulary_and_people(self):
        source = presets.detail("relaxed")
        for part, actions in pose_actions.ACTIONS.items():
            for action in actions:
                key = ("right_" if part in ("hand", "arm", "leg") else "") + part
                with self.subTest(key=key, action=action):
                    draft, limited = pose_actions.adjust(source, 1, {key:action}, {})
                    presets.skeleton(draft)
                    self.assertTrue(action == "straight" or limited or draft["people"] != source["people"] or draft["hidden"] != source["hidden"])
        pair = presets.detail("companions")
        for person in (1, 2):
            draft, _ = pose_actions.adjust(pair, person, {"head": "tilt_right", "hide": "wrists"}, {})
            self.assertEqual(pair["people"][2-person], draft["people"][2-person])
            self.assertNotEqual(pair["people"][person-1], draft["people"][person-1])
            self.assertEqual(draft["hidden"][person-1], [4, 7])
            self.assertFalse(draft["hidden"][2-person])
        guide = mcp_task_tools.get_toolbox(self.ctx, skill="poses")
        self.assertEqual(guide["multiple"]["companions"], 2)
        self.assertIn("screen left", guide["next"])
        self.assertNotIn("people", json.dumps(guide))

    def test_search_recency_exact_names_and_private_filter(self):
        for name, title, stamp in (("aaa", "Moonstep", 100), ("zzz", "Moonstep higher", 200)):
            presets.save({**presets.skeleton(presets.BUILTINS["companions"]), "name":name,
                          "title":{"zh":"练习动作" + name, "en":title}})
            os.utime(presets.library() / (name + ".json"), (stamp, stamp))
        self.assertEqual([p["id"] for p in presets.listing()["items"][-2:]], ["user:zzz", "user:aaa"])
        def lookup(term):
            return mcp_task_tools.get_toolbox(self.ctx, skill="poses:" + term)
        self.assertEqual(lookup("MOONSTEP")["poses"][0], "user:aaa")
        self.assertEqual(lookup("练习动作")["poses"], ["user:zzz", "user:aaa"])
        self.assertEqual(lookup("user:aaa")["multiple"], {"user:aaa":2})
        self.assertEqual(lookup("missing-xyz")["poses"], [])
        with self.assertRaises(ToolError):
            lookup("q"*129)
        self.private.return_value = True
        with mock.patch.object(presets, "listing", side_effect=AssertionError):
            self.assertEqual(lookup("挥手")["poses"], ["wave"])
            self.assertEqual(lookup("user:zzz")["poses"], [])
            self.assertNotIn("personal", lookup("练习动作"))

    def test_large_library_keeps_short_guide(self):
        personal = [{"id":"user:" + str(n) + "x"*52, "title":{"zh":"骨架"*30}, "editable":False} for n in range(95)]
        rows = [presets.summary(p) for p in presets.BUILTINS.values()] + personal
        depths = [{"id":"depth:" + str(n) + "x"*52, "title":{"zh":"深度"*30}} for n in range(40)]
        with mock.patch.object(presets, "listing", side_effect=lambda kind="pose": {"items": rows if kind == "pose" else depths}):
            guide = mcp_poses.guide(False)
            self.assertEqual(len(guide["depth_maps"]), 3)
            last = personal[-1]["id"]
            match = mcp_poses.guide(False, last)
            self.assertNotIn(last, guide["poses"])
            self.assertEqual(match["poses"], [last])
            self.assertEqual(match["images_only"], [last])
        self.assertLess(len(mcp_poses.tool_text(guide).encode()), 3800)
        self.assertIn("wave", guide["poses"])
        self.assertIn("person", guide["example"])
        self.assertTrue(guide["more"])
        self.assertEqual(set(guide["images_only"]), set(guide["personal"]))

    def test_bad_arguments_and_private_ids_are_refused_before_io(self):
        with mock.patch.object(mcp_canvas_edit, "_page") as page:
            for bad in ({"person": 0}, {"person": True}, {"person": 2}, {"adjust": {"hand": "higher"}},
                        {"adjust": {"right_hand": [0, 0]}}, {"adjust": {"right_hand": "unknown"}},
                        {"draft": {}}, {"node_id": 2}, {"to": "image", "node_id": False},
                        {"to": "save", "revision": "x"}, {"to": "save", "title": 1}):
                with self.subTest(bad=bad), self.assertRaises(ToolError):
                    mcp_canvas_edit.add_nodes(self.ctx, pose_id="wave", pose_options=bad)
            self.private.return_value = True
            with mock.patch.object(presets, "listing", side_effect=AssertionError), \
                    mock.patch.object(presets, "locate", side_effect=AssertionError):
                guide = mcp_task_tools.get_toolbox(self.ctx, skill="poses")
                self.assertNotIn("personal", guide)
                self.assertNotIn("save", guide["pose_options"]["to"])
                for dest in ("image", "block", "save"):
                    with self.assertRaisesRegex(ToolError, "Private"):
                        mcp_canvas_edit.add_nodes(self.ctx, pose_id="user:guess", pose_options={"to": dest})
                with self.assertRaisesRegex(ToolError, "Private"):
                    mcp_canvas_edit.add_nodes(self.ctx, pose_id="wave", pose_options={"to": "save"})
            page.assert_not_called()

    def test_image_destination_no_sampler(self):
        with mock.patch.object(mcp_canvas_edit, "_page", return_value={"node_id":23}) as page, \
                mock.patch.object(mcp_canvas_edit, "_allowed") as allowed:
            mcp_canvas_edit.add_nodes(self.ctx, pose_id="wave", pose_options={
                "to":"image", "node_id":23, "adjust":{"left_hand":"higher"}})
            allowed.assert_called_once_with(self.ctx, ["LoadImage"])
            self.assertEqual(page.call_count, 1)
            action, data = page.call_args.args
            self.assertEqual((action, data["node_id"]), ("add_nodes", 23))
            self.assertTrue((self.root / "input" / data["pose_image"]).exists())

    def test_save_confirmation_refusal_recheck_and_copy(self):
        args = {"pose_id":"companions", "pose_options":{"to":"save", "person":2, "title":"Pair",
                                                         "adjust":{"head":"tilt_left"}}}
        with mock.patch.object(mcp_poses, "_page", return_value=False) as consent, \
                mock.patch.object(mcp_canvas_edit, "_page", side_effect=AssertionError):
            self.assertFalse(mcp_canvas_edit.add_nodes(self.ctx, **args)["saved"])
            self.assertFalse(presets.library().exists())
            self.assertEqual(consent.call_args.args[0], "pose_confirm")
            self.assertTrue(consent.call_args.args[1]["preview"].startswith("iVBOR"))
            consent.return_value = True
            self.private.side_effect = [False, True]
            with self.assertRaises(ToolError):
                mcp_canvas_edit.add_nodes(self.ctx, **args)
            self.private.side_effect = None
            saved = mcp_canvas_edit.add_nodes(self.ctx, **args)
            self.assertTrue(saved["saved"])
            pose = presets.detail(saved["pose_id"])
            self.assertTrue(pose["editable"])
            self.assertEqual(pose["title"]["zh"], "Pair")
            self.assertEqual(len(list(presets.library().glob("*.json"))), 1)
            self.assertFalse((self.root/"input").exists())
            with self.assertRaises(ToolError):
                mcp_canvas_edit.add_nodes(self.ctx, nodes={"x":{}}, **args)
