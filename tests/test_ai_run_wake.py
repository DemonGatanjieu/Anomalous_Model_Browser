"""An AI brought back by its own app when its run ends (api/ai_run_wake.py): the command it leaves waiting, what that
prints, and the line for the user when nobody comes. A stand-in queue's history, a real local server."""
import asyncio
import sys
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from yarl import URL

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1]), str(PLUGIN / "tests")]

from api import ai_gates, ai_run_wake, ai_task_runs, ai_tasks, local_guard  # noqa: E402
from api.ai_task_results import _stop_running  # noqa: E402
from test_ai_tasks import isolate, ok  # noqa: E402

DONE = {"p1": {"status": {"completed": True}}}
APP = "Claude Code"


class WakeTests(unittest.TestCase):
    def setUp(self):
        isolate()
        self.task = ai_tasks.begin_task(APP, "雨夜")["id"]
        self.step = ai_tasks.record(APP, "run_workflow", {}, ok({"queued": 1}), time.time())["id"]
        with ai_tasks._lock:
            self.run_()["prompt_ids"] = ["p1"]
        self.mode = mock.patch.object(ai_gates, "run_wait", return_value="wake")
        self.mode.start()
        self.notes = []
        for patch in (mock.patch.object(ai_tasks, "_notify", side_effect=lambda task, extra=None: self.notes.append(extra)),
                      mock.patch.object(ai_run_wake, "POLL_SECONDS", 0.02)):
            patch.start()
            self.addCleanup(patch.stop)
        self.addCleanup(mock.patch.stopall)

    def run_(self):
        return ai_tasks._load()[self.task]["steps"][-1]

    def finish(self, history=None):
        ai_task_runs._finish_run(self.task, self.step, ["p1"], history or DONE)

    def waited(self, during, step=None):
        """What the command prints when `during()` happens while it waits."""
        async def go():
            app = web.Application()
            app.router.add_get(ai_run_wake.ROUTE, ai_run_wake.api_wait)
            async with TestClient(TestServer(app)) as client:
                call = asyncio.create_task(client.get(ai_run_wake.ROUTE, params={"step": step or self.step}))
                await asyncio.sleep(0.15)
                self.assertEqual(call.done(), during is None, "held while the run goes")
                if during:
                    await asyncio.to_thread(during)
                return await (await asyncio.wait_for(call, 5)).text()
        return asyncio.run(go())

    def test_the_answers_about_a_run_carry_the_command(self):
        going = ai_task_runs.status(APP, task_id=self.task)
        self.assertIn(f"?step={self.step}", going["wait_command"])
        self.assertIn("wait_command", going["next"])
        self.assertIn("end your turn", going["next"])
        self.assertNotIn("wait_seconds", going["next"], "no polling")
        self.assertEqual(ai_task_runs.news(self.task)["wait_command"], going["wait_command"])
        with ai_tasks._lock:
            self.run_()["listening"] = 1
        waiting = ai_task_runs.status(APP, task_id=self.task)
        self.assertNotIn("wait_command", waiting, "one command is enough")
        self.assertIn("end your turn", waiting["next"])

    def test_only_for_an_app_that_runs_commands_and_when_the_user_chose_it(self):
        chat = ai_task_runs.status("ChatGPT", task_id=self.task)
        self.assertNotIn("wait_command", chat)
        self.assertIn("the user tells you", chat["next"])
        for mode in ("call", "wait"):
            with mock.patch.object(ai_gates, "run_wait", return_value=mode):
                self.assertNotIn("wait_command", ai_task_runs.status(APP, task_id=self.task), mode)

    def test_the_command_ends_with_the_run_and_the_user_is_not_called(self):
        with mock.patch.object(ai_run_wake.threading, "Timer") as timer:
            line = self.waited(self.finish)
        self.assertIn(f'run_status with task="{self.task}"', line)
        self.assertTrue(line.isascii(), "any console can print it")
        timer.assert_called_once_with(ai_run_wake.GRACE_SECONDS, ai_run_wake._unanswered, (self.task, self.step))
        self.assertNotIn("call_ai", self.run_())
        self.assertNotIn("listening", self.run_())
        self.assertNotIn({"ran": "done"}, self.notes, "no notice: the AI is on its way")
        self.assertEqual(ai_task_runs.status(APP, task_id=self.task)["state"], "done")
        ai_run_wake._unanswered(self.task, self.step)
        self.assertNotIn("call_ai", self.run_(), "it came: nothing for the user to do")

    def test_an_ai_that_does_not_come_leaves_the_user_the_line(self):
        with mock.patch.object(ai_run_wake.threading, "Timer"):
            self.waited(self.finish)
        self.assertIn("woken", self.run_())
        ai_run_wake._unanswered(self.task, self.step)
        self.assertTrue(self.run_()["call_ai"])
        self.assertNotIn("woken", self.run_())
        self.assertEqual(self.notes[-1], {"ran": "done"})

    def test_a_call_that_waits_for_the_run_is_told_and_the_user_left_alone(self):
        with mock.patch.object(ai_run_wake.threading, "Timer"), mock.patch.object(ai_gates, "run_wait", return_value="call"), \
                mock.patch.object(ai_task_runs.time, "sleep", side_effect=lambda _: self.finish()):
            self.assertEqual(ai_task_runs.status(APP, task_id=self.task, wait_seconds=30)["state"], "done")
        self.assertTrue(self.run_()["told"])
        self.assertNotIn("call_ai", self.run_())
        self.assertNotIn({"ran": "done"}, self.notes, "no notice of what the AI already sees")
        self.assertNotIn("listening", self.run_())

    def test_a_call_that_ran_out_of_time_brings_the_command(self):
        clock = iter(range(0, 1000, 20))
        with mock.patch.object(ai_task_runs.time, "monotonic", side_effect=lambda: next(clock)), \
                mock.patch.object(ai_task_runs.time, "sleep"):
            self.assertIn("wait_command", ai_task_runs.status(APP, task_id=self.task, wait_seconds=30))

    def test_nobody_waiting_is_the_users_to_tell_at_once(self):
        self.finish()
        self.assertTrue(self.run_()["call_ai"])
        self.assertEqual(self.notes[-1], {"ran": "done"})

    def test_a_stopped_run_ends_the_command_too(self):
        with ai_tasks._lock:
            self.run_()["stop"] = "user"
        line = self.waited(lambda: self.finish({"p1": {"status": {"status_str": "error"}}}))
        self.assertIn("The user stopped this run", line)
        self.assertNotIn("woken", self.run_())
        self.assertNotIn("call_ai", self.run_())

    def test_a_run_that_failed_or_is_not_there_answers_at_once(self):
        self.finish({"p1": {"status": {"status_str": "error"}}})
        self.assertIn("did not finish", self.waited(None))
        self.assertIn("no such run", self.waited(None, step="nothing"))
        self.assertIn("no such run", self.waited(None, step='x" & calc'))

    def test_the_command_reaches_the_address_the_app_came_by(self):
        before = dict(ai_run_wake._address)
        self.addCleanup(ai_run_wake._address.update, before)
        for url, host, target in (("http://127.0.0.1:18188/anomalous/mcp", "127.0.0.1", "http://127.0.0.1:18188/"),
                                  ("https://localhost:8443/anomalous/mcp", "localhost", "https://localhost:8443/"),
                                  ("http://[::1]:8188/anomalous/mcp", "::1", "http://[::1]:8188/")):
            ai_run_wake.seen(SimpleNamespace(url=URL(url), scheme=URL(url).scheme))
            line = ai_run_wake.command("abc")
            self.assertIn(f'--noproxy {host} "{target}anomalous/ai_run_wait?step=abc"', line)
            self.assertEqual(" -k " in line, url.startswith("https"))

    def test_this_computer_only_and_nothing_waits_after_a_restart(self):
        self.assertIn(ai_run_wake.ROUTE, local_guard.LOCAL_GETS)
        task = {"steps": [{"state": "running", "listening": 1}]}
        self.assertTrue(_stop_running(task))
        self.assertNotIn("listening", task["steps"][0])

    def test_a_sheet_brings_the_command_with_its_receipt(self):
        result = ok({"sheet": "s1", "note": "It takes a while."})
        ai_run_wake.tell_sheet(result, APP, self.step)
        self.assertIn(self.step, result["structuredContent"]["wait_command"])
        self.assertIn("wait_command", result["content"][0]["text"])
        chat = ok({"sheet": "s1"})
        ai_run_wake.tell_sheet(chat, "ChatGPT", self.step)
        self.assertNotIn("wait_command", chat["structuredContent"])

    def test_a_long_run_is_followed_while_comfyui_has_it(self):
        clock = SimpleNamespace(now=0.0)
        queue = mock.Mock()
        queue.get_current_queue.side_effect = lambda: ([(0, "p1", {})], []) if clock.now < 5 * ai_tasks.RUN_WATCH_SECONDS else ([], [])
        queue.get_history.side_effect = lambda prompt_id: DONE if clock.now >= 5 * ai_tasks.RUN_WATCH_SECONDS else {}
        with mock.patch.object(ai_task_runs.threading, "Thread", side_effect=lambda target, **_: SimpleNamespace(start=target)), \
                mock.patch.object(ai_task_runs, "_queue", return_value=queue), \
                mock.patch.object(ai_task_runs, "_registry", return_value=None), \
                mock.patch.object(ai_task_runs.time, "monotonic", side_effect=lambda: clock.now), \
                mock.patch.object(ai_task_runs.time, "sleep", side_effect=lambda _: setattr(clock, "now", clock.now + 600)):
            ai_task_runs.watch(self.step, {"prompt_ids": ["p1"]})
        self.assertEqual(self.run_()["state"], "done", "two and a half hours, not given up after thirty minutes")


if __name__ == "__main__":
    unittest.main()
