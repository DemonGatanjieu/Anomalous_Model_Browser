"""Privacy mode (api/ai_privacy.py): a private task's pictures never leave through any tool, nor
through what is added after the tool (run pictures, the user's messages); the switch per task and
the default, told to the AI; a call tied to no task is private when in doubt; the card shows no
pictures. Temporary folders only."""
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1]), str(PLUGIN / "tests")]

from api import ai_decisions, ai_gates, ai_privacy, ai_sealed_models, ai_tasks, mcp_apps, mcp_server, mcp_task_tools  # noqa: E402
from test_mcp import rpc  # noqa: E402  (its module keeps tasks and gates in temporary folders)

SETTING = os.path.join(tempfile.mkdtemp(prefix="amb_privacy_"), "ai_privacy.json")
PICTURE = {"type": "image", "data": "aGVsbG8=", "mimeType": "image/png"}


def with_picture(*args, **kwargs):
    data = {"done": True}
    return {"content": [{"type": "text", "text": json.dumps(data)}, PICTURE], "structuredContent": data, "isError": False}


class PrivacyTests(unittest.TestCase):
    def setUp(self):
        ai_tasks._tasks, ai_tasks._current = None, {}
        for name in os.listdir(ai_tasks.tasks_dir()):
            os.remove(os.path.join(ai_tasks.tasks_dir(), name))
        if os.path.exists(SETTING):
            os.remove(SETTING)
        for patcher in (mock.patch.object(ai_privacy, "_path", lambda: SETTING),
                        mock.patch.object(ai_sealed_models, "_library", return_value=[]),  # no model library here
                        mock.patch.object(mcp_server, "_node_list", return_value={})):  # no ComfyUI here
            patcher.start()
            self.addCleanup(patcher.stop)

    def task(self, private=None):
        task = ai_tasks.begin_task("test", "a private picture", new_task=True)
        if private is not None:
            ai_privacy.set_private(task["id"], private)
        return task["id"]

    def test_guard_takes_the_pictures_out_and_says_why(self):
        kept = ai_privacy.guard(with_picture(), True)
        self.assertEqual([item["type"] for item in kept["content"]], ["text", "text"])
        self.assertEqual(kept["structuredContent"]["privacy"], ai_privacy.NOTE)
        self.assertIn(PICTURE, ai_privacy.guard(with_picture(), False)["content"])
        plain = {"content": [{"type": "text", "text": "{}"}], "structuredContent": {}}
        self.assertNotIn("privacy", ai_privacy.guard(plain, True)["structuredContent"], "nothing taken, nothing said")

    def test_private_prompt_edit_requires_a_known_sealed_fragment(self):
        task = self.task(True)
        old = "private indigo lighthouse"
        seals = mcp_server.ai_sealed.Seals(task)
        token = seals.seal(old)
        seals.save()
        def edit(find):
            return rpc("tools/call", {"name": "set_prompt", "arguments": {
                "task": task, "prompt": "warm lights", "find": find}}, "set_prompt")["result"]
        from api import mcp_actions
        with mock.patch.object(ai_gates, "check", return_value=None), mock.patch.object(
                mcp_actions, "_page", return_value={"edited": True, "node_id": 3}) as page:
            for guess in ("indigo", "[P999]", ""):
                self.assertTrue(edit(guess)["isError"])
            page.assert_not_called()
            result = edit(token)
            self.assertFalse(result["isError"], result)
            self.assertEqual(page.call_args.args[1]["find"], old)
            self.assertNotIn(old, json.dumps(result))

    def test_added_hidden_trigger_is_sealed_on_receipt_and_later_canvas_reads(self):
        mid, word = "loras:0:fixture.safetensors", "ember_phrase"
        task = self.task(False)
        def answer(data):
            return {"structuredContent": data, "content": [{"type": "text", "text": json.dumps(data)}]}
        with mock.patch.object(ai_privacy.ai_model_choice, "marks", return_value={"hidden": [mid], "shown": []}), \
                mock.patch.object(ai_privacy.ai_model_choice, "words_of", return_value={mid: [word]}):
            for private in (False, True):
                result = ai_privacy.guard(answer({"guidance": {"model_id": mid, "trigger_words": [word],
                    "user_notes": "Trigger: " + word}, "trigger_present": [True]}), private, task, tool="add_lora")
                self.assertNotIn(word, json.dumps(result).lower())
                self.assertNotIn("fixture.safetensors", json.dumps(result))
                self.assertIn("[P", json.dumps(result))
                canvas = ai_privacy.guard(answer({"settings": {"text": "wide shot, " + word.upper()}}),
                                          private, task, tool="describe_canvas")
                self.assertNotIn(word, json.dumps(canvas).lower())

    def test_default_hidden_lora_seals_its_trigger_inside_search_note(self):
        mid, tag = "loras:0:private.safetensors", "secret_ink"
        data = {"models": [{"model_id": mid, "note_for_ai": "Trigger: SECRET_INK. Keep the sky open.",
                            "trigger_words": ["wardrobe"]}]}
        with mock.patch.object(ai_privacy, "model_rules_of", return_value={
                "hides_all": True, "private_ids": [], "public_ids": []}), mock.patch.object(
                ai_privacy.ai_model_choice, "words_of", return_value={mid: [tag]}):
            result = ai_privacy.guard({"structuredContent": data, "content": [
                {"type": "text", "text": json.dumps(data)}]}, True, self.task(True), tool="search_models")
        self.assertNotIn(tag, json.dumps(result).lower())
        self.assertNotIn("private.safetensors", json.dumps(result))
        self.assertIn("Keep the sky open.", result["structuredContent"]["models"][0]["note_for_ai"])

    def test_private_add_lora_keeps_local_note_private_even_if_model_is_public(self):
        from api import mcp_actions
        mid = "loras:0:public.safetensors"
        note = "Core trigger: secret_ink\nPrivate costume instructions"
        task = self.task(True)
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(
                ai_privacy, "model_rules_of", return_value=False), mock.patch.object(
                ai_gates, "check", return_value=None), mock.patch.object(
                mcp_actions, "_resolve_model", return_value=("loras", 0, folder, os.path.join(folder, "public.safetensors"))), mock.patch.object(
                mcp_actions.model_guide, "get_metadata", return_value={"ai_note": note}), mock.patch.object(
                mcp_actions, "_page", return_value={"trigger_present": [True], "trigger_fill": "added"}) as page:
            result = rpc("tools/call", {"name": "add_lora", "arguments": {"model_id": mid, "fill_trigger": True,
                "task": task}}, "add_lora")["result"]
            self.assertFalse(result["isError"], result)
            self.assertEqual(page.call_args.args[1]["core"], "secret_ink")
            self.assertTrue(page.call_args.args[1]["fill_trigger"])
            self.assertIn("added", json.dumps(result))
            for secret in ("secret_ink", "costume instructions"):
                self.assertNotIn(secret, json.dumps(result))

    def test_model_history_masks_complete_paths_and_combo_names_on_both_channels(self):
        mid = "checkpoints:0:known.safetensors"
        path, combo = "private study/secret frame.png", "named by user.safetensors"
        def result():
            data = {"model_id": mid, "recent_outputs": {"total": 1, "images": [path]},
                    "related_combos": {"total": 1, "combos": [{"name": combo, "lora_layers": 0}]}}
            return {"content": [{"type": "text", "text": json.dumps(data)}], "structuredContent": data}

        task = self.task(True)
        with mock.patch.object(ai_privacy, "model_rules_of", return_value=False):
            sealed = ai_privacy.guard(result(), True, task, tool="get_model")
        masked = sealed["structuredContent"]
        self.assertEqual(json.loads(sealed["content"][0]["text"]), masked)
        self.assertRegex(masked["recent_outputs"]["images"][0], r"^\[img\d+\]$")
        self.assertRegex(masked["related_combos"]["combos"][0]["name"], r"^\[P\d+\]$")
        with mock.patch.object(ai_privacy.ai_model_choice, "marks", return_value={"hidden": [mid]}):
            hidden = ai_privacy.guard(result(), False, self.task(False), tool="get_model")
        self.assertNotIn("recent_outputs", json.dumps(hidden))
        self.assertNotIn("related_combos", json.dumps(hidden))
        self.assertNotIn(mid, json.dumps(hidden))

    def test_private_grid_and_comparison_return_no_picture_or_filenames(self):
        from PIL import Image
        from api import mcp_look, mcp_tools
        if not mcp_look.evolution_engine.ENGINE.is_file():
            self.skipTest("release engine required")
        task = self.task(True)
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(
                mcp_tools.folder_paths, "get_output_directory", return_value=folder), mock.patch.object(
                ai_gates, "check", return_value=None):
            names = ["private-roof.png", "private-shore.png"]
            for name in names:
                Image.new("RGB", (160, 96), "red").save(Path(folder, name))
            result = rpc("tools/call", {"name": "zoom_image", "arguments": {"image": names[0],
                "compare_with": names[1:], "grid": True, "task": task}}, "zoom_image")["result"]
            self.assertFalse(result["isError"], result)
            self.assertEqual(len(result["structuredContent"]["panels"]), 2)
            self.assertTrue(all(item["type"] == "text" for item in result["content"]))
            for secret in [*names, "/9j/"]:
                self.assertNotIn(secret, json.dumps(result))

    def test_no_tool_lets_a_picture_through_for_a_private_task(self):
        task = self.task(True)
        with mock.patch.object(mcp_server, "call_tool", side_effect=with_picture), \
                mock.patch.object(ai_gates, "check", return_value=None), \
                mock.patch.object(mcp_server.ai_task_runs, "watch"), \
                mock.patch.object(mcp_server.ai_run_tracking, "wait_for_receipt"):
            for name in mcp_server.TOOLS:
                with self.subTest(tool=name):
                    result = rpc("tools/call", {"name": name, "arguments": {"task": task}}, name)["result"]
                    self.assertFalse([item for item in result["content"] if item.get("type") == "image"])
                    self.assertNotIn("aGVsbG8=", json.dumps(result))

    def test_pictures_added_after_the_tool_are_taken_out_too(self):
        task = self.task(True)
        add = lambda result, task_id: result["content"].append(PICTURE)  # as a finished run's pictures are
        with mock.patch.object(mcp_server.ai_task_runs, "show_pictures", side_effect=add):
            result = rpc("tools/call", {"name": "get_answers", "arguments": {"task": task}}, "get_answers")["result"]
        self.assertNotIn("aGVsbG8=", json.dumps(result))
        self.task(False)  # another task, not private: the run's pictures go to the AI
        with mock.patch.object(mcp_server.ai_task_runs, "show_pictures", side_effect=add):
            result = rpc("tools/call", {"name": "get_answers", "arguments": {}}, "get_answers")["result"]
        self.assertIn("aGVsbG8=", json.dumps(result))

    def test_the_switch_per_task_is_told_to_the_ai_and_a_decision(self):
        task = self.task()
        self.assertFalse(ai_privacy.is_private(ai_tasks.get_task(task)))
        ai_privacy.set_private(task, True)
        ai_privacy.set_private(task, True)  # again: nothing new
        record = ai_tasks.get_task(task)
        steps = [step for step in record["steps"] if step["tool"] == "user_privacy"]
        self.assertEqual(len(steps), 1)
        self.assertFalse(steps[0]["delivered"])
        self.assertIn("privacy mode on", steps[0]["text"])
        self.assertIn("The user turned privacy mode on: no pictures reach you", ai_decisions.lines(record))
        with self.assertRaises(ValueError):
            ai_privacy.set_private(task, "yes")

    def test_the_default_and_calls_tied_to_no_task(self):
        self.assertFalse(ai_privacy.applies(None))
        ai_privacy.set_default(True)
        task = self.task()
        self.assertTrue(ai_privacy.applies(task), "a new task follows the default")
        self.assertTrue(ai_privacy.applies(None))
        ai_privacy.set_default(False)
        self.assertTrue(ai_privacy.applies(task), "a task private by the old default stays private")
        self.assertTrue(ai_privacy.applies(None), "an unfinished private task: in doubt, private")
        ai_tasks.get_task(task)  # loaded
        with ai_tasks._lock:
            ai_tasks._load()[task]["ended"] = time.time()
        self.assertFalse(ai_privacy.applies(None))

    def test_begin_task_says_so_and_the_card_shows_no_pictures(self):
        task = self.task(True)
        with mock.patch.object(mcp_task_tools, "_blocks", lambda ctx: {}):
            answer = mcp_task_tools.begin_task({"client": "test", "task": task}, "a private picture")
        self.assertEqual(answer["privacy"], ai_privacy.NOTE)
        self.assertNotIn("skills", answer, "no prompt advice: the user writes the prompts")
        with ai_tasks._lock:
            ai_tasks._load()[task]["steps"].append({"id": "r", "at": time.time(), "tool": "run_workflow", "kind": "run",
                                                    "results": [{"type": "image", "filename": "a.png", "subfolder": ""}]})
        with mock.patch.object(mcp_apps, "_picture", return_value={"name": "a.png", "src": "data:image/png;base64,aGVsbG8="}):
            view = mcp_apps.task_view({"client": "test"}, task=task)
            self.assertEqual((view["pictures"], view["private"]), ([], True))
            ai_privacy.set_private(task, False)
            self.assertEqual(len(mcp_apps.task_view({"client": "test"}, task=task)["pictures"]), 1)

    def test_api_get_reports_privacy_models_flag(self):
        import asyncio
        from types import SimpleNamespace
        from api import ai_tasks_routes

        task = self.task(True)
        req = SimpleNamespace(match_info={"task_id": task})
        with mock.patch.object(ai_tasks_routes.ai_pictures, "mark_gone"):
            resp = asyncio.run(ai_tasks_routes.api_get(req))
        payload = json.loads(resp.text)["task"]
        self.assertTrue(payload["private"])
        self.assertTrue(payload["privacy_models"])


if __name__ == "__main__":
    unittest.main()
