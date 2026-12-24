"""The getting-started checklist (api/first_steps.py): ticks come from what happened, whoever did it; it ends by itself and
starts anew when asked; only its own task's AI is told the next step, in answers that stay small."""
import os
import sys
import tempfile
import time
import types
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1]), str(PLUGIN / "tests")]

from api import ai_run_watch, ai_tasks, first_steps, mcp_situation, mcp_task_tools, scan_summary, skill_pack_install  # noqa: E402
from api.mcp_tools import tool_text  # noqa: E402
from api.path_utils import atomic_write_json  # noqa: E402
from test_ai_tasks import isolate, ok  # noqa: E402

CARD = {"name": "card:moss-poster", "kind": "card", "title": {"zh": "海报", "en": "Posters"}}


class FirstStepsTests(unittest.TestCase):
    def setUp(self):
        isolate()
        folder = tempfile.mkdtemp(prefix="amb_first_steps_")
        self.scan = os.path.join(folder, "last_scan.json")
        self.output = os.path.join(folder, "output")
        os.makedirs(self.output)
        self.summary = {"total": 3, "matched": 0, "unmatched": 0, "new": 3}
        self.lacking = []
        self.runs = {}
        queue = types.SimpleNamespace(get_history=lambda max_items=None: self.runs)
        server = types.ModuleType("server")
        server.PromptServer = types.SimpleNamespace(instance=types.SimpleNamespace(prompt_queue=queue, send_sync=lambda *_: None))
        example = {"id": "text_to_picture", "title": {}, "version": {}, "lacks": []}
        for patch in (mock.patch.object(first_steps, "last_scan_path", lambda: self.scan),
                      mock.patch.object(first_steps.folder_paths, "get_output_directory", lambda: self.output),
                      mock.patch.object(scan_summary, "_kept", lambda: None),
                      mock.patch.object(scan_summary, "_work_out", lambda: self.summary),
                      mock.patch.object(first_steps, "_lacking_cards", lambda: list(self.lacking)),
                      mock.patch.object(skill_pack_install, "add", lambda _name: self.lacking.clear()),
                      mock.patch.object(first_steps.example_workflows, "listing", lambda: [example]),
                      mock.patch.object(first_steps.ai_starters, "base_models", lambda: 2),
                      mock.patch.object(ai_run_watch, "vram", lambda: None),
                      mock.patch.object(mcp_situation, "ask_page", lambda *_args, **_more: {"node_count": 0}),
                      mock.patch.dict(sys.modules, {"server": server})):
            patch.start()
            self.addCleanup(patch.stop)
        if os.path.exists(first_steps._path()):
            os.remove(first_steps._path())

    def scanned(self, kind="all"):
        self.summary.update(matched=2, unmatched=1, new=0)
        atomic_write_json(self.scan, {"kind": kind, "finished": time.time() + 1, "counts": {"covers": 2, "covers_missed": 1}})

    def drew(self, seconds=1):
        self.runs = {"p": {"outputs": {"9": {"images": [{"filename": "a.png"}]}},
                           "status": {"messages": [["execution_success", {"timestamp": (time.time() + seconds) * 1000}]]}}}

    def ticks(self):
        return {step["id"]: step["done"] for step in first_steps.look()["steps"]}

    def test_someone_new_sees_it_and_what_happens_ticks_it(self):
        first_steps.begin()
        self.assertEqual(self.ticks(), {"machine": True, "models": False, "workflow": False, "picture": False}, "no card to add here: no such step")
        self.scanned("one")
        self.assertTrue(self.ticks()["models"], "every model known, whatever scanned them")
        first_steps.change("opened")
        self.assertTrue(self.ticks()["workflow"])
        self.drew()
        seen = first_steps.look()
        self.assertTrue(seen["ended"] and seen["shown"], "all done: said once")
        self.assertEqual((first_steps.look()["shown"], first_steps.look()["steps"]), (False, []))

    def test_one_model_scanned_of_many_is_not_the_scan(self):
        first_steps.begin()
        atomic_write_json(self.scan, {"kind": "one", "finished": time.time() + 1, "counts": {}})
        self.assertFalse(self.ticks()["models"])

    def test_pictures_from_before_amb_count_and_prove_a_workflow(self):
        Path(self.output, "sub").mkdir()
        Path(self.output, "sub", "old.PNG").write_bytes(b"x")
        first_steps.begin()
        self.assertEqual(self.ticks(), {"machine": True, "models": False, "workflow": True, "picture": True})

    def test_whoever_scanned_before_it_never_sees_it_until_asked_and_then_anew(self):
        self.scanned()
        Path(self.output, "old.png").write_bytes(b"x")
        os.utime(self.scan)
        first_steps.begin()
        self.assertFalse(first_steps.look()["shown"])
        with mock.patch.object(first_steps, "time", types.SimpleNamespace(time=lambda: time.time() + 60)):
            first_steps.change("show")
            self.assertEqual(self.ticks(), {"machine": True, "models": False, "workflow": False, "picture": False}, "only what happens from now on")
        self.drew(90)
        self.assertTrue(self.ticks()["picture"])

    def test_put_away_and_back_keeps_the_ticks(self):
        first_steps.begin()
        first_steps.change("opened")
        first_steps.change("hide")
        self.assertFalse(first_steps.look()["shown"])
        first_steps.change("show")
        self.assertTrue(first_steps.look()["shown"] and self.ticks()["workflow"])
        self.assertFalse(first_steps.change("anything else"))

    def test_only_its_own_task_is_told_the_next_step(self):
        first_steps.begin()
        self.lacking.append(CARD)
        other = ai_tasks.begin_task("Else", "别的事", session="s2")["id"]
        task = ai_tasks.start_task("起步清单")["id"]
        first_steps.change("task", task)
        self.assertIsNone(first_steps.for_ai(other))
        began = mcp_task_tools.begin_task({"client": "Flash"}, "清单", task=task)
        self.assertEqual(began["task"], task)
        told = began["first_steps"]
        self.assertTrue(told["now"].startswith("models: scan_models("))
        self.assertEqual((told["done"], told["after"]), (["machine", "cards"], ["workflow", "picture"]), "the cards were put in by AMB itself")
        self.assertEqual(first_steps.look()["task"], {"id": task, "taken": True})
        self.scanned()
        got = mcp_situation.get_situation({"client": "Flash"}, task)
        self.assertEqual(got["next"], "Do first_steps.now.")
        self.assertIn('open_workflow(workflow="', got["first_steps"]["now"])
        self.assertLessEqual(len(tool_text(got)), mcp_situation.BUDGET)
        ai_tasks.record("Flash", "open_workflow", {}, ok({}), time.time(), False, task_id=task)
        self.assertTrue(self.ticks()["workflow"], "the AI's own call opened one")
        self.drew()
        self.assertIn("done=true", mcp_situation.get_situation({"client": "Flash"}, task)["first_steps"]["now"])
        ai_tasks.report("Flash", "好了", done=True, task_id=task)
        self.assertIsNone(first_steps.look()["task"])

    def test_what_an_ai_is_told_when_things_are_missing(self):
        do = {step["id"]: step["do"] for step in first_steps.STEPS}
        self.assertIn("ask_user", do["models"]({"total": 0}))
        self.assertIn("official:", do["workflow"]({"ready": None}))
        self.assertIsNone(do["machine"])


if __name__ == "__main__":
    unittest.main()
