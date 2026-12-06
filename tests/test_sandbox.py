"""The sandbox (api/sandbox.py): entering copies AMB's folders and every store works on the copy;
changes that would reach outside it are refused; leaving throws the copy away and leaves the real
folders exactly as they were; a restart stays inside until the user leaves."""
import asyncio
import importlib.util
import json
import os
import sys
import threading
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from aiohttp import web
from aiohttp.test_utils import make_mocked_request

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import (  # noqa: E402
    activity_log, ai_model_choice, ai_tasks, material_store, materials, notebooks, parameters, recipe_store, sandbox,
    trash, usage_ledger, workflow_saves,
)

REAL = {
    "workflows/anomalous_materials/a.json": {"kind": "prompt_plan", "name": "mine"},
    "workflows/anomalous_recipes/r.json": {"name": "recipe"},
    "workflows/anomalous_saves/index.json": {"groups": []},
    "anomalous/activity_log.json": [{"what": "real"}],
    "anomalous/ai_tasks/t1.json": {"id": "t1"},
    "anomalous/amb-next/index.json": {"derived": True},
    "anomalous/cache/card_thumbnails/x.json": {"cache": True},
    "default/workflows/mine.json": {"nodes": []},  # ComfyUI's own workflows: not AMB's, not copied
}


def own(name):
    """api/`name`.py loaded afresh: other tests replace its folder function for good (tasks_dir, log_path)."""
    spec = importlib.util.spec_from_file_location(f"api._own_{name}", PLUGIN / "api" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


OWN = {name: own(name) for name in ("ai_tasks", "activity_log")}


def tree(root):
    """Every file under `root` with its bytes, for comparing before and after."""
    found = {}
    for folder, _dirs, files in os.walk(root):
        for name in files:
            path = os.path.join(folder, name)
            found[os.path.relpath(path, root).replace(os.sep, "/")] = Path(path).read_bytes()
    return found


def ask(method, path):
    async def handler(request):
        return web.Response(text="done")
    request = make_mocked_request(method, path, headers={"Host": "127.0.0.1:8188"})
    response = asyncio.run(sandbox.middleware(request, handler))
    return response.status, response.text


class SandboxTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.user = Path(os.path.realpath(temp.name))
        for relative, value in REAL.items():
            path = self.user / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(value), encoding="utf-8")
        patch = mock.patch.object(sandbox.folder_paths, "get_user_directory", return_value=str(self.user))
        patch.start()
        self.addCleanup(patch.stop)
        busy = mock.patch.object(sandbox, "_queue_busy", return_value=False)
        busy.start()
        self.addCleanup(busy.stop)
        # materials._sync_store_compatibility may have left another test's stand-in here: the store's own.
        own = mock.patch.object(material_store, "get_materials_dir", materials._store_get_materials_dir)
        own.start()
        self.addCleanup(own.stop)
        sandbox._on[0] = False
        self.addCleanup(lambda: sandbox._on.__setitem__(0, False))
        self.before = tree(self.user)
        self.addCleanup(self.join_cleaners)

    def join_cleaners(self):
        with sandbox._cleanup_lock:
            threads = list(sandbox._cleaners.values())
        for thread in threads:
            thread.join(5)
            self.assertFalse(thread.is_alive())

    def test_leave_detaches_before_cleanup_and_reentry_uses_a_new_copy(self):
        sandbox.enter()
        hold = threading.Event()
        started = threading.Event()
        remove = sandbox.shutil.rmtree
        def slow(path):
            started.set()
            if not hold.wait(5):
                raise OSError("cleanup did not resume")
            remove(path)
        with mock.patch.object(sandbox.shutil, "rmtree", side_effect=slow):
            try:
                self.assertTrue(sandbox.leave())
                self.assertTrue(started.wait(2))
                sandbox.enter()
            finally:
                hold.set()
                self.join_cleaners()
        self.assertTrue(Path(sandbox._state_path()).is_file())

    def test_failed_detach_preserves_active_copy(self):
        sandbox.enter()
        with mock.patch.object(sandbox.os, "rename", side_effect=PermissionError):
            with self.assertRaises(PermissionError):
                sandbox.leave()
        sandbox.load()
        self.assertTrue(sandbox.is_on())

    def test_kept_response_follows_each_sandbox_switch(self):
        from api import engine_worker, kept_images
        self.addCleanup(engine_worker.close)
        recipe = Path(recipe_store.get_recipes_dir()) / "r.json"
        def save(path, name):
            path.write_text(json.dumps({"name": name, "source_image": {"filename": "a.png"}}))
        def name():
            return kept_images._kept_images()[0]["recipe"]["name"]
        save(recipe, "real")
        self.assertEqual(name(), "real")
        sandbox.enter()
        try:
            save(Path(recipe_store.get_recipes_dir()) / "r.json", "copy")
            self.assertEqual(name(), "copy")
        finally:
            sandbox.leave()
        self.assertEqual(name(), "real")

    def test_entering_copies_ams_folders_and_every_store_works_on_the_copy(self):
        self.assertFalse(sandbox.is_on())
        sandbox.enter()
        root = self.user / sandbox.FOLDER
        self.assertTrue(sandbox.is_on())
        copied = tree(root)
        for relative in ("workflows/anomalous_materials/a.json", "workflows/anomalous_recipes/r.json",
                         "anomalous/activity_log.json", "anomalous/ai_tasks/t1.json", "workflows/anomalous_saves/index.json"):
            self.assertEqual(copied[relative], self.before[relative], relative)
        self.assertNotIn("anomalous/amb-next/index.json", copied)
        self.assertNotIn("anomalous/cache/card_thumbnails/x.json", copied)  # a cache, remade when needed
        self.assertNotIn("default/workflows/mine.json", copied)
        for where in (material_store.get_materials_dir(), recipe_store.get_recipes_dir(), notebooks.get_notebooks_dir(),
                      parameters.get_parameters_dir(), workflow_saves.saves_dir(), OWN["ai_tasks"].tasks_dir(),
                      OWN["activity_log"].log_path(), usage_ledger.ledger_path()):
            self.assertTrue(sandbox.holds(where), where)

    def test_what_is_saved_inside_is_gone_on_leaving_and_the_real_folders_are_untouched(self):
        sandbox.enter()
        Path(material_store.get_materials_dir(), "tried.json").write_text("{}", encoding="utf-8")
        Path(material_store.get_materials_dir(), "a.json").write_text('{"changed": true}', encoding="utf-8")
        Path(OWN["ai_tasks"].tasks_dir(), "t2.json").write_text("{}", encoding="utf-8")
        self.assertTrue(sandbox.leave())
        self.assertFalse(sandbox.is_on())
        self.assertFalse((self.user / sandbox.FOLDER).exists())
        self.join_cleaners()
        self.assertEqual(tree(self.user), self.before)
        self.assertEqual(Path(material_store.get_materials_dir()), self.user / "workflows" / "anomalous_materials")

    def test_a_restart_stays_inside_until_the_user_leaves(self):
        sandbox.enter()
        sandbox._on[0] = False
        sandbox.load()  # a new ComfyUI: read from the state file
        self.assertTrue(sandbox.is_on())
        self.assertTrue(sandbox.status()["since"])
        sandbox.leave()
        sandbox.load()
        self.assertFalse(sandbox.is_on())

    def test_changes_reaching_outside_are_refused_and_the_copys_own_go_through(self):
        sandbox.enter()
        for path in ("/anomalous/save_config", "/anomalous/delete_model", "/anomalous/update_metadata", "/anomalous/scan_all",
                     "/anomalous/download/start", "/anomalous/backup/apply", "/anomalous/version/switch",
                     "/anomalous/ai_model_choice", "/anomalous/delete_gallery_image", "/anomalous/something_new"):
            status, text = ask("POST", path)
            self.assertEqual((status, json.loads(text)["code"]), (403, "sandbox"), path)
        for method, path in (("POST", "/anomalous/save_prompt_plan"), ("POST", "/anomalous/update_material"),
                             ("POST", "/anomalous/ai_tasks/abc/message"), ("POST", "/anomalous/ai_tasks"),
                             ("POST", "/anomalous/job_sheet/start"), ("POST", "/anomalous/sandbox"), ("POST", "/anomalous/mcp"),
                             ("GET", "/anomalous/materials"), ("POST", "/anomalous/resolve_hash_batch"), ("POST", "/prompt")):
            self.assertEqual(ask(method, path), (200, "done"), path)
        self.assertEqual(ask("POST", "/anomalous/ai_tasks_other")[0], 403)  # a prefix is a whole path part
        sandbox.leave()
        self.assertEqual(ask("POST", "/anomalous/save_config"), (200, "done"))

    def test_deleting_in_the_copy_skips_the_recycle_bin(self):
        sandbox.enter()
        tried = Path(material_store.get_materials_dir(), "a.json")
        with mock.patch.object(trash, "_recycle", side_effect=AssertionError("recycled")):
            self.assertEqual(trash.move_to_trash(str(tried)), [str(tried)])
        self.assertFalse(tried.exists())
        outside = self.user / "default" / "workflows" / "mine.json"
        with mock.patch.object(trash, "_recycle", return_value=[str(outside)]) as recycle:
            trash.move_to_trash(str(outside))
        recycle.assert_called_once_with(str(outside))

    def test_a_models_own_file_is_not_written_inside(self):
        sandbox.enter()
        with mock.patch.object(ai_model_choice.mcp_tools, "_resolve_model", side_effect=AssertionError("looked up")):
            with self.assertRaises(ValueError):
                ai_model_choice.choose("some/model.safetensors", name="hidden")

    def test_switching_clears_model_resolution_membership_and_evidence(self):
        from api import model_resolution, resolution_index
        path = self.user / "fixture.gguf"
        path.touch()
        path.with_suffix(".info").write_text(json.dumps({"files": [{"hashes": {"SHA256": "A" * 64}}]}))
        with mock.patch.object(model_resolution.folder_paths, "get_folder_paths", return_value=[str(self.user)]):
            for switch in (sandbox.enter, sandbox.leave):
                rows = model_resolution._collect_resolution_candidates(["checkpoints"])
                self.assertTrue(model_resolution._resolve_from_candidates(rows, "A" * 64)["found"])
                switch()
                self.assertEqual(resolution_index._members.cache_info().currsize, 0)
                self.assertEqual(resolution_index._read_hash.cache_info().currsize, 0)

    def test_switching_forgets_what_was_read_in_the_other_place(self):
        activity_log._entries = [{"what": "real, in memory"}]
        usage_ledger._ledger = {"started": 1}
        with ai_tasks._lock:
            ai_tasks._current["app"] = "t1"
        sandbox.enter()
        self.assertIsNone(activity_log._entries)
        self.assertIsNone(usage_ledger._ledger)
        self.assertEqual(ai_tasks._current, {})
        sandbox.leave()
        self.join_cleaners()
        self.assertEqual(tree(self.user), self.before)

    def test_switching_waits_for_the_queue(self):
        with mock.patch.object(sandbox, "_queue_busy", return_value=True):
            with self.assertRaises(RuntimeError):
                sandbox.enter()
        self.assertFalse(sandbox.is_on())
        self.assertFalse((self.user / sandbox.FOLDER).exists())

    def test_a_copy_that_fails_halfway_leaves_nothing_behind(self):
        real_copy = sandbox.shutil.copy2
        calls = []

        def copy_then_fail(*args, **kwargs):
            calls.append(args)
            if len(calls) == 2:
                raise OSError("disk full")
            return real_copy(*args, **kwargs)

        with mock.patch.object(sandbox.shutil, "copy2", side_effect=copy_then_fail):
            with self.assertRaises(OSError):
                sandbox.enter()
        self.assertFalse(sandbox.is_on())
        self.assertFalse((self.user / sandbox.FOLDER).exists())
        self.join_cleaners()
        self.assertEqual(tree(self.user), self.before)


if __name__ == "__main__":
    unittest.main()
