"""What a start with an AI needs to know (api/ai_starters.py): the saved workflows with their presets and which tool
list the AI app that came last holds; and the words of the starts' forms (ui_ai_start_form.js) in both languages."""
import json
import os
import re
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import ai_callers, ai_starters, ai_tasks, mcp_directory, mcp_server, mcp_tool_sets  # noqa: E402

_ROOT = tempfile.mkdtemp(prefix="amb_starters_")
ai_tasks.tasks_dir = lambda: os.path.join(_ROOT, "anomalous", "ai_tasks")
os.makedirs(ai_tasks.tasks_dir(), exist_ok=True)
ai_tasks._tasks = None


class StarterTests(unittest.TestCase):
    def test_workflows_come_by_name_with_their_presets(self):
        recipes = [{"filename": "b.json", "data": {"name": "Beta"}}, {"filename": "a.json", "data": {}}]
        with mock.patch.object(ai_starters, "_list_recipes", return_value=recipes) as listed, \
                mock.patch.object(ai_starters, "plans", return_value={"b.json": [("p1.json", "Night"), ("p2.json", "Snow")]}):
            self.assertEqual(ai_starters.workflows(), [
                {"name": "a.json", "file": "a.json", "presets": []},
                {"name": "Beta", "file": "b.json", "presets": [{"file": "p1.json", "name": "Night"}, {"file": "p2.json", "name": "Snow"}]}])
        self.assertNotIn("with_workflow", listed.call_args.kwargs, "the cards' workflows themselves are not read")

    def test_the_app_that_came_last_is_told_with_the_tool_list_it_holds(self):
        self.addCleanup(setattr, mcp_directory, "_lists", None)  # the cache filled here must not reach other tests
        with mock.patch.object(ai_tasks, "list_tasks", return_value=[{"client": "AI", "updated": 1.0}]):
            self.assertIsNone(ai_starters.last_app(mcp_server._tools), "no app named itself")
        mcp_directory._lists = {}
        latest = [{"client": "", "updated": 3.0}, {"client": "antigravity-client", "updated": time.time()}]
        with mock.patch.object(mcp_directory, "_path", return_value=os.path.join(_ROOT, "lists.json")),                 mock.patch.object(ai_tasks, "list_tasks", return_value=latest):
            self.assertEqual(ai_starters.last_app(mcp_server._tools)["tools"], "unknown", "never seen fetching a list")
            core = mcp_tool_sets.chosen("core", mcp_server.TOOLS)
            mcp_directory.listed("antigravity-client", mcp_server._tools(core))
            app = ai_starters.last_app(mcp_server._tools)
            self.assertEqual((app["client"], app["tools"]), ("antigravity-client", "core"))
            mcp_directory.listed("antigravity-client", mcp_server._tools())
            self.assertEqual(ai_starters.last_app(mcp_server._tools)["tools"], "all")
            mcp_directory.listed("antigravity-client", mcp_server._tools()[:3])
            self.assertEqual(ai_starters.last_app(mcp_server._tools)["tools"], "other", "an older Anomalous's list")

    def test_base_models_are_counted_from_comfyuis_own_listing(self):
        listed = {"checkpoints": ["a.safetensors", "b.safetensors"]}
        with mock.patch.object(ai_starters.folder_paths, "get_filename_list", side_effect=lambda name: listed[name]):
            self.assertEqual(ai_starters.base_models(), 2, "a folder this ComfyUI does not know counts nothing")
        listed["diffusion_models"] = ["c.gguf"]
        with mock.patch.object(ai_starters.folder_paths, "get_filename_list", side_effect=lambda name: listed[name]):
            self.assertEqual(ai_starters.base_models(), 3)

    def test_the_app_that_called_last_is_kept_for_the_connect_guide(self):
        self.addCleanup(ai_callers._seen.clear)
        ai_callers._seen.clear()
        self.assertIsNone(ai_callers.latest(), "nobody called since ComfyUI started")
        ai_callers.note("Claude Code", now=10.0)
        ai_callers.note("Cursor", now=20.0)
        ai_callers.note("Claude Code", now=30.0)
        self.assertEqual(ai_callers.latest(), {"client": "Claude Code", "at": 30.0})
        for index in range(ai_callers.MAX_SEEN + 5):
            ai_callers.note(f"app {index}", now=100.0 + index)
        self.assertEqual(len(ai_callers._seen), ai_callers.MAX_SEEN, "the oldest go")
        self.assertEqual(ai_callers.latest()["client"], f"app {ai_callers.MAX_SEEN + 4}")

    def test_every_start_has_its_words_in_both_languages(self):
        modules = PLUGIN / "web" / "modules"
        words = (modules / "locales.js").read_text(encoding="utf-8")
        table = (modules / "ai_start_scenes.js").read_text(encoding="utf-8")
        form = (modules / "ui_ai_start_form.js").read_text(encoding="utf-8")
        scenes = re.findall(r"^    (\w+): \{ icon: '\w+', (?:sure: \[([^\]]*)\])?", table.split("const ASKS")[0], re.M)
        self.assertEqual([name for name, _ in scenes], ["say", "picture", "like", "plan", "models", "private", "voice"])
        keys = {f"aiStart_{name}_title" for name, _ in scenes}
        keys |= {f"copilotStartSure_{tag}" for _, sure in scenes for tag in re.findall(r"'(\w+)'", sure)}
        promises = re.findall(r"(\w+): \[('[^\]]*)\]", re.search(r"const PROMISES = \{(.*?)\};", form).group(1))
        self.assertEqual([name for name, _ in promises], ["say", "private", "voice"], "the starts with a form")
        for name, kinds in promises:
            keys |= {f"aiStart_{name}_body"} | {f"aiStart_{name}_{kind}" for kind in re.findall(r"'(\w+)'", kinds)}
            keys |= {f"aiStartSheet_{kind}" for kind in re.findall(r"'(\w+)'", kinds)}
        keys |= set(re.findall(r"'(aiStart\w+)'", table + form))
        for key in sorted(keys):
            self.assertEqual(words.count(f"        {key}: "), 2, key)


if __name__ == "__main__":
    unittest.main()
