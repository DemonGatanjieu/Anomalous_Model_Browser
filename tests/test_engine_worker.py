"""Exercise pipe recovery with actual child processes and cached file edits with actual stores."""
import concurrent.futures
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]
from api import engine_worker, evolution_engine as engine, notebooks, sandbox

CHILD = """
import json, os, sys, time
for line in sys.stdin.buffer:
    value = json.loads(line)
    if value.get("crash"): os._exit(7)
    if value.get("wait"): time.sleep(30)
    print(json.dumps({"pid":os.getpid(), "value":value}), flush=True)
"""


class WorkerTests(unittest.TestCase):
    def test_concurrent_calls_timeout_crash_and_binary_replacement(self):
        engine_worker.close()
        self.addCleanup(engine_worker.close)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "fixture"
            path.touch()
            spawn = subprocess.Popen
            def child(args, **kwargs):
                return spawn([sys.executable, "-u", "-c", CHILD], **kwargs)
            def once(_path, payload, _timeout):
                return {"protocol_version": 2, "modes": ["serve"]} if payload == {"op": "health"} else {"once": payload}
            with patch.object(engine, "ENGINE", path), patch.object(engine, "_invoke", side_effect=once), patch.object(subprocess, "Popen", side_effect=child):
                with concurrent.futures.ThreadPoolExecutor(4) as pool:
                    values = list(pool.map(lambda i: engine.invoke({"seq": i}), range(12)))
                self.assertEqual([v["value"]["seq"] for v in values], list(range(12)))
                self.assertEqual(len({v["pid"] for v in values}), 1)
                first = engine_worker._worker.process
                path.write_bytes(b"replacement")
                self.assertNotEqual(engine.invoke({"seq": 12})["pid"], first.pid)
                self.assertIsNotNone(first.poll())
                for payload in ({"crash": True}, {"wait": True}):
                    proc = engine_worker._worker.process
                    self.assertEqual(engine.invoke(payload, timeout=0.3), {"once": payload})
                    self.assertIsNotNone(proc.poll())
                    self.assertIn("pid", engine.invoke({"again": True}))

    def test_older_protocol_two_worker_skips_unadvertised_kept_all(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "older"
            path.touch()
            with patch.object(engine, "ENGINE", path), patch.object(engine, "_invoke", return_value={"protocol_version": 2}) as probe:
                fallback = lambda: ["local"]
                self.assertEqual(engine.native_or(lambda: self.fail("unknown operation"), fallback, op="kept_all"), ["local"])
                probe.assert_called_once_with(path, {"op": "health"}, 5)

    @unittest.skipUnless(engine.ENGINE.exists(), "local release worker not built")
    def test_settle_releases_actual_databases_on_windows(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "notes").mkdir()
            db = root / "index.sqlite"
            request = {"op":"recipe_source", "kind":"combo", "db":str(db), "root":str(root / "notes"), "subfolder":"", "filename":"x.png"}
            self.addCleanup(engine_worker.close)
            engine.invoke(request)
            proc = engine_worker._worker.process
            with sandbox._settle():
                self.assertIsNotNone(proc.poll())
            db.unlink()
            engine.invoke(request)
            self.assertTrue(db.is_file())
            engine_worker.close()

    @unittest.skipUnless(engine.ENGINE.exists(), "local release worker not built")
    def test_sandbox_only_keeps_index_inside_its_copy(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(engine.folder_paths, "get_user_directory", return_value=tmp):
            sandbox.enter()
            try:
                root = Path(notebooks.get_notebooks_dir())
                db = engine.index_db("combo-sources-v1", root)
                self.assertTrue(sandbox.holds(db))
                engine.invoke({"op":"recipe_source", "kind":"combo", "root":str(root), "db":db, "filename":"x.png", "subfolder":""})
                self.assertTrue(Path(db).is_file())
            finally:
                self.assertTrue(sandbox.leave())
            self.assertFalse(Path(db).exists())
            self.assertFalse((Path(tmp) / "amb-next").exists())
            with self.assertRaisesRegex(RuntimeError, "Sandbox was closed"):
                engine.index_db("combo-sources-v1", root)
            # The temporary user directory must outlive the async discard it contains.
            with sandbox._cleanup_lock:
                cleaners = list(sandbox._cleaners.values())
            for thread in cleaners:
                thread.join(5)
                self.assertFalse(thread.is_alive())

    def test_cache_reuses_only_unchanged_files_and_forgets_old_home(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with patch.object(notebooks, "get_notebooks_dir", return_value=str(root)), patch.object(notebooks, "_read_notebook", wraps=notebooks._read_notebook) as read:
                for file in ("a", "b"):
                    (root / (file + ".json")).write_text(json.dumps({"name":file}))
                self.assertEqual(len(notebooks._list_notebooks()), 2)
                notebooks._list_notebooks()
                self.assertEqual(read.call_count, 2)
                (root/"a.json").write_text('{"name":"external"}')
                (root/"b.json").unlink()
                self.assertEqual([n["name"] for n in notebooks._list_notebooks()], ["external"])
                self.assertEqual(read.call_count, 3)
                notebooks._save_notebook("a.json", {"name":"internal"})
                self.assertEqual(notebooks._list_notebooks()[0]["name"], "internal")
                notebooks.forget_notebooks()
                notebooks._list_notebooks()
                self.assertEqual(read.call_count, 5)
                (root/"a.json").write_bytes(b"{")
                for _ in range(2):
                    warnings = {}
                    with self.assertLogs(notebooks.__name__, level="WARNING"):
                        self.assertEqual(notebooks._list_notebooks(warnings), [])
                    self.assertEqual(warnings["skipped_combos"]["count"], 1)
                self.assertEqual(read.call_count, 6)
                (root/"a.json").write_text('{"name":"fixed"}')
                self.assertEqual(notebooks._list_notebooks()[0]["name"], "fixed")
