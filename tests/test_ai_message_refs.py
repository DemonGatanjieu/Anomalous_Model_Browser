"""What a message's "@" point at (ai_message_refs.py): checked when it is left, given to the AI
with the message, each thing in full or marked missing, pictures attached with what made them."""
import unittest
from unittest import mock

from test_ai_tasks import OUTPUT, isolate, ok
from test_ai_run_map import lora_workflow, picture
from api import ai_message_refs, ai_panels, ai_tasks
from api.mcp_tools import ToolError


class RefsTests(unittest.TestCase):
    def setUp(self):
        isolate()
        self.task = ai_tasks.begin_task("A", "Refs")["id"]
        patcher = mock.patch.object(ai_tasks.folder_paths, "get_output_directory", return_value=OUTPUT)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_what_the_at_points_at_reaches_the_ai_in_full(self):
        combo = {"name": "水彩风景", "model": "a.safetensors", "prompt": "watercolor"}
        refs = [{"kind": "combos", "id": "水彩风景", "label": "水彩风景"}, {"kind": "combos", "id": "水彩风景"},
                {"kind": "models", "id": "loras:0:gone.safetensors", "label": "gone"},
                {"kind": "pictures", "id": picture("ref.png", lora_workflow()), "label": "ref.png"},
                {"kind": "nodes", "id": "KSampler", "label": "K采样器"}]
        step = ai_panels.leave_message(self.task, "用 @水彩风景 的感觉重画 @ref.png", refs)
        self.assertEqual(len(step["refs"]), 4, "each thing once")
        with mock.patch("api.mcp_tools.list_combos", return_value={"combos": [combo]}), \
                mock.patch("api.mcp_tools.get_model", side_effect=ToolError("gone")):
            result = ai_panels.attach_pending(ok({}), "A", task_id=self.task)
        message = result["structuredContent"]["user_messages"][0]
        by_kind = {item["kind"]: item for item in message["refs"]}
        self.assertEqual(by_kind["combos"]["details"], combo)
        self.assertEqual(by_kind["combos"]["said_as"], "@水彩风景")
        self.assertTrue(by_kind["models"]["missing"])
        self.assertEqual(by_kind["pictures"]["made_with"]["models"], ["Kirazuri_v4"])
        self.assertIn("find_nodes", by_kind["nodes"]["note"])
        self.assertEqual(sum(1 for item in result["content"] if item.get("type") == "image"), 1, "the picture itself goes along")
        self.assertNotIn("_pictures", message)

    def test_a_deleted_picture_is_marked_gone_and_the_ai_told_plainly(self):
        import os
        from api import ai_pictures, ai_task_changes
        name = picture("bye.png")
        with ai_tasks._lock:
            task = ai_tasks._load()[self.task]
            task["steps"].append({"id": "made", "at": 1.0, "tool": "run_workflow", "ok": True, "state": "done",
                                  "results": [{"type": "image", "folder": "output", "filename": each, "subfolder": ""} for each in (name, picture("stay.png"))]})
            ai_tasks._save(task)
        os.remove(os.path.join(OUTPUT, name))
        marked = ai_pictures.mark_gone(ai_tasks.get_task(self.task))
        results = marked["steps"][-1]["results"]
        self.assertEqual([item.get("gone", False) for item in results], [True, False])
        self.assertNotIn("gone", ai_tasks.get_task(self.task)["steps"][-1]["results"][0], "only the page's copy is marked")
        words = ai_task_changes._change_text({"action": "image_delete", "target": "bye.png", "source": "gallery"})
        self.assertIn("do not use, show or hand it in again", words)

    def test_a_plain_message_has_no_refs_and_bad_refs_are_refused(self):
        self.assertNotIn("refs", ai_panels.leave_message(self.task, "继续"))
        # Pictures alone, no words: still a message.
        alone = ai_panels.leave_message(self.task, "", [{"kind": "pictures", "id": "ref.png", "label": "ref.png"}])
        self.assertEqual((alone["text"], [ref["id"] for ref in alone["refs"]]), ("", ["ref.png"]))
        for refs in ("x", [{"kind": "files", "id": "a"}], [{"kind": "models", "id": ""}], [{"kind": "nodes", "id": str(n)} for n in range(13)]):
            with self.assertRaises(ai_panels.PanelError, msg=refs):
                ai_panels.leave_message(self.task, "看这个", refs)
        self.assertEqual(ai_message_refs.clean(None), [])

    def test_exact_names_are_resolved_before_search_limits(self):
        from api import mcp_tools

        names = [f'cat {i}' for i in range(60)] + ['cat']
        combos = [{'name': name, 'data': {'promptEn': 'watercolor'}} for name in names]
        recipes = [{'filename': f'{i}.json', 'data': {'name': name}} for i, name in enumerate(names)]
        recipes.append({'filename': 'unnamed.json', 'data': {}})
        with mock.patch("api.notebooks._list_notebooks", return_value=combos), \
                mock.patch.object(mcp_tools, '_list_recipes', return_value=recipes):
            for kind, lister in [('combos', mcp_tools.list_combos), ('workflows', mcp_tools.list_workflows)]:
                self.assertEqual([item['name'] for item in lister('cat', 5)[kind]], ['cat'])
                result = ai_message_refs.message_of({'refs': [{'kind': kind, 'id': 'cat', 'label': 'cat'}]})
                self.assertEqual(result['refs'][0]['details']['name'], 'cat')
                self.assertIsNone(ai_message_refs.lookup(kind, 'missing'))
            self.assertEqual(ai_message_refs.lookup('workflows', 'unnamed.json')['name'], 'unnamed.json')

    def test_saved_prompt_blocks_match_the_studio_tracks(self):
        from api.material_schema import prompt_plan_text

        parts = [{"category": "style", "positive": "ink", "negative": "fog"},
                 {"category": "style", "role": "positive", "positive": "dusk", "negative": "wrong track"},
                 {"category": "style", "positive": "off", "enabled": False}]
        for version, raw, positive in ((2, "", "ink,\ndusk"), (2, " edited ", " edited "),
                                       (1, "edited", "ink\ndusk\nedited"), (1, "ink\ndusk", "ink\ndusk"),
                                       (1, "ink,\ndusk", "ink,\ndusk")):
            with self.subTest(version=version, raw=raw):
                plan = {"version": version, "positive": raw, "parts": parts}
                self.assertEqual(prompt_plan_text(plan, "positive"), positive)
                self.assertEqual(prompt_plan_text(plan, "negative"), "fog")
        plan = {"version": 2, "parts": [{"category": "specific", "role": "positive", "positive": "，ink,  "}]}
        self.assertEqual(prompt_plan_text(plan, "positive"), "ink")

    def test_long_prompt_files_are_only_exposed_to_the_local_picker(self):
        from api import ai_toolbox_catalog as catalog, mcp_tools

        catalog.forget()
        self.addCleanup(catalog.forget)
        summary = {"filename": "local-private.json", "name": "Study", "kind": "prompt_plan"}
        with mock.patch.object(mcp_tools, "_list_materials", return_value=[summary]), \
                mock.patch.object(mcp_tools, "_read_material", return_value={"plan": {"positive": "A" * 1400}}), \
                mock.patch.object(catalog, "_combos", return_value=[]), mock.patch.object(catalog, "_workflows", return_value=[]), \
                mock.patch.object(catalog, "_models", return_value=[]):
            public = mcp_tools.list_saved_prompts("Study")["prompts"][0]
            self.assertNotIn("material_file", public)
            cold = ai_message_refs.lookup("prompts", "Study")
            local, = catalog.everything()["prompts"]
            self.assertEqual(local["material_file"], summary["filename"])
            self.assertEqual(ai_message_refs.lookup("prompts", "Study"), cold)
            self.assertNotIn("material_file", cold)

    def test_search_uses_complete_literal_text_before_clipping_the_preview(self):
        from api import mcp_tools

        pos = "  <lora:ink:0.7>  &amp;\n" + "a" * 1200 + " tail"
        neg = "fog\n  <raw>"
        summary = {"filename": "sample.json", "name": "study", "kind": "prompt_plan"}
        with mock.patch.object(mcp_tools, "_list_materials", return_value=[summary]), \
                mock.patch.object(mcp_tools, "_read_material", return_value={"plan": {"positive": pos, "negative": neg}}):
            row, = mcp_tools.list_saved_prompts("tail")["prompts"]
            self.assertEqual((row["positive"], row["negative"]), (pos[:1200] + "…", neg))
            self.assertEqual(row["truncated"], ["positive"])
            self.assertEqual(mcp_tools.list_saved_prompts("<lora:ink:0.7>")["prompts"], [row])

    def test_saved_prompt_name_wins_over_substrings_and_embedded_ids(self):
        from api import ai_toolbox_catalog as catalog, mcp_tools

        catalog.forget()
        self.addCleanup(catalog.forget)
        names = ["cat extra", "cat", "combo:cat", "cat"]
        summaries = [{"filename": str(i), "name": name, "kind": "prompt_plan"} for i, name in enumerate(names)]
        with mock.patch.object(mcp_tools, "_list_materials", return_value=summaries), \
                mock.patch.object(mcp_tools, "_read_material", return_value={"plan": {"positive": "actual"}}) as read, \
                mock.patch.object(catalog, "_combos") as combos, mock.patch.object(catalog, "_models") as models:
            result = mcp_tools.list_saved_prompts("cat", 1)
            self.assertEqual((result["total_matches"], [p["name"] for p in result["prompts"]]), (2, ["cat"]))
            self.assertEqual(read.call_count, 2)
            self.assertEqual(ai_message_refs.lookup("prompts", "combo:cat")["source"], "saved")
            self.assertIsNone(ai_message_refs.lookup("prompts", "gone"))
            self.assertEqual(read.call_count, 3)
            combos.assert_not_called()
            models.assert_not_called()

    def test_ways_and_ref_notes_reach_the_ai(self):
        from api import reference_blocks

        self.assertIn("ways", ai_message_refs.KINDS)
        self.assertIsNone(ai_message_refs.lookup("ways", "no_such_way"))
        with self.assertRaises(ai_message_refs.RefsError):
            ai_message_refs.clean([{"kind": "ways", "id": "upscale", "note": 123}])
        cleaned = ai_message_refs.clean([
            {"kind": "ways", "id": "upscale", "label": "放大", "attached": True, "note": "   "},
            {"kind": "nodes", "id": "KSampler", "label": "KSampler", "attached": False, "note": "  " + ("x" * 250) + "  "},
        ])
        self.assertTrue(cleaned[0]["attached"])
        self.assertNotIn("note", cleaned[0])
        self.assertNotIn("attached", cleaned[1])
        self.assertEqual(len(cleaned[1]["note"]), ai_message_refs.MAX_NOTE)

        step = ai_panels.leave_message(self.task, "", [
            {"kind": "ways", "id": "upscale", "label": "放大", "attached": True, "note": "  final pass 1.5x  "},
            {"kind": "nodes", "id": "KSampler", "label": "KSampler", "note": "use dpmpp_2m"},
        ])
        result = ai_panels.attach_pending(ok({}), "A", task_id=self.task)
        message = result["structuredContent"]["user_messages"][0]
        self.assertIn("user_note", message["refs_note"])
        self.assertIn("get_toolbox", message["refs_note"])
        by_kind = {item["kind"]: item for item in message["refs"]}
        self.assertTrue(by_kind["ways"]["handed"])
        self.assertNotIn("handed", by_kind["nodes"])
        self.assertEqual(by_kind["ways"]["details"]["name"], "upscale")
        self.assertTrue(by_kind["ways"]["details"]["title"])
        self.assertTrue(by_kind["ways"]["details"]["about"])
        self.assertEqual(by_kind["ways"]["details"]["call"], reference_blocks.call("upscale"))
        self.assertEqual(by_kind["ways"]["user_note"], "final pass 1.5x")
        self.assertIn("find_nodes", by_kind["nodes"]["note"])
        self.assertEqual(by_kind["nodes"]["user_note"], "use dpmpp_2m")


if __name__ == "__main__":
    unittest.main()
