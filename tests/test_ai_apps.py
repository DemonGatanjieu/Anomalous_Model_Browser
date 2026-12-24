"""Which AI apps are on this computer (api/ai_apps.py), and the empty folder OpenCode is opened in."""
import asyncio
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import ai_apps, local_guard


class AiApps(unittest.TestCase):
    def setUp(self):
        self.base = tempfile.TemporaryDirectory()
        self.addCleanup(self.base.cleanup)
        patch = mock.patch.dict(os.environ, {"LOCALAPPDATA": self.base.name})
        patch.start()
        self.addCleanup(patch.stop)

    def answer(self, here):
        with mock.patch.object(ai_apps, "installed", return_value=here):
            return json.loads(asyncio.run(ai_apps.api_ai_apps(None)).text)

    def test_the_folder_is_made_only_for_opencode(self):
        self.assertEqual(self.answer(["claude"]), {"apps": ["claude"], "folder": ""})
        self.assertEqual(os.listdir(self.base.name), [])
        folder = self.answer(["claude", "opencode"])["folder"]
        self.assertEqual((os.path.dirname(folder), os.listdir(folder)), (self.base.name, []))
        self.assertEqual(self.answer(["opencode"])["folder"], folder)  # there already: the same one

    def test_another_system_cannot_say(self):
        with mock.patch.object(sys, "platform", "linux"):
            self.assertIsNone(ai_apps.installed())
        self.assertTrue(self.answer(None)["folder"])

    def test_a_folder_that_cannot_be_made(self):
        Path(self.base.name, "Anomalous").write_text("a file is there")
        self.assertEqual(self.answer(["opencode"])["folder"], "")

    @unittest.skipUnless(sys.platform == "win32", "asks Windows")
    def test_windows_names_the_app_of_a_link(self):
        with mock.patch.object(ai_apps, "APPS", ("http", "anomalous-no-such-app")):
            self.assertEqual(ai_apps.installed(), ["http"])

    def test_only_this_computer_may_ask(self):
        self.assertIn("/anomalous/ai_apps", local_guard.LOCAL_GETS)


if __name__ == "__main__":
    unittest.main()
