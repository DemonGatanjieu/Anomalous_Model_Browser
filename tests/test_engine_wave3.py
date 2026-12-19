"""Wave 3 tests: bulk channel isolation, 4 MiB frame limit, clean fallbacks, and Rust/Python parity."""
import concurrent.futures
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
import zlib

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import (
    engine_worker,
    evolution_engine as engine,
    gallery_fields as fields,
    gallery_index as index,
    image_search,
    media_ratings,
    model_catalog,
    rating_rules,
    sandbox,
)
from api.model_constants import MODEL_EXTENSIONS

CHILD = """
import json, os, sys, time
for line in sys.stdin.buffer:
    value = json.loads(line)
    if value.get("sleep"):
        time.sleep(value["sleep"])
    print(json.dumps({"pid": os.getpid(), "tag": value.get("tag"), "size": len(line)}), flush=True)
"""


def _chunk(name, data):
    return struct.pack(">I4s", len(data), name) + data + b"\0" * 4


def _png(w, h, chunks):
    body = b"".join(_chunk(kind, payload) for kind, payload in chunks)
    return (
        image_search.PNG_SIGNATURE
        + _chunk(b"IHDR", struct.pack(">II", w, h) + b"\0" * 5)
        + body
        + _chunk(b"IDAT", b"no pixels")
    )


def _jpeg(w, h):
    # Minimal SOI + SOF0 segment with height, width
    sof = struct.pack(">BHHB", 8, h, w, 3) + b"\x01\x11\x00\x02\x11\x00\x03\x11\x00"
    return b"\xff\xd8\xff\xc0" + struct.pack(">H", len(sof) + 2) + sof + b"\xff\xd9"


def _webp_vp8x(w, h):
    payload = b"\x00" * 4 + (w - 1).to_bytes(3, "little") + (h - 1).to_bytes(3, "little")
    return b"RIFF" + struct.pack("<I", 4 + 8 + len(payload)) + b"WEBP" + b"VP8X" + struct.pack("<I", len(payload)) + payload


def _gif(w, h):
    return b"GIF89a" + struct.pack("<HH", w, h) + b"\x00\x00\x00;"


def _engine_has_op(op):
    if not engine.ENGINE.exists():
        return False
    info = engine.ENGINE.stat()
    status, _, _, ops = engine._probe(engine.ENGINE, info.st_mtime_ns, info.st_size)
    return status == "ready" and op in ops


class ChannelIsolationTests(unittest.TestCase):
    def setUp(self):
        engine_worker.close()
        self.addCleanup(engine_worker.close)

    def _mock_env(self, path):
        spawn = subprocess.Popen

        def child(args, **kwargs):
            return spawn([sys.executable, "-u", "-c", CHILD], **kwargs)

        def once(_path, payload, _timeout):
            if payload == {"op": "health"}:
                return {"protocol_version": 2, "modes": ["serve"], "ops": ["gallery_facts", "folder_trees"]}
            return {"once": payload}

        return (
            patch.object(engine, "ENGINE", path),
            patch.object(engine, "_invoke", side_effect=once),
            patch.object(subprocess, "Popen", side_effect=child),
        )

    def test_default_and_bulk_channels_do_not_block_each_other(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "fixture"
            path.touch()
            p1, p2, p3 = self._mock_env(path)
            with p1, p2, p3:
                bulk_started = threading.Event()
                bulk_result = {}

                def run_bulk():
                    bulk_started.set()
                    bulk_result["value"] = engine.invoke({"tag": "bulk", "sleep": 0.45}, channel="bulk")

                t = threading.Thread(target=run_bulk)
                t.start()
                bulk_started.wait(1)
                time.sleep(0.08)

                t0 = time.monotonic()
                fg = engine.invoke({"tag": "fg"})
                elapsed = time.monotonic() - t0
                t.join(3)

                self.assertEqual(fg["tag"], "fg")
                self.assertEqual(bulk_result["value"]["tag"], "bulk")
                self.assertNotEqual(fg["pid"], bulk_result["value"]["pid"])
                self.assertLess(elapsed, 0.35, "default channel was blocked by bulk channel")

                default_proc = engine_worker._worker.process
                bulk_proc = engine_worker._channels["bulk"].worker.process
                engine_worker.close()
                self.assertIsNotNone(default_proc.poll())
                self.assertIsNotNone(bulk_proc.poll())
                self.assertIsNone(engine_worker._worker)

    def test_stopped_drains_and_stops_all_channels(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "fixture"
            path.touch()
            p1, p2, p3 = self._mock_env(path)
            with p1, p2, p3:
                r1 = engine.invoke({"tag": "d"})
                r2 = engine.invoke({"tag": "b"}, channel="bulk")
                self.assertNotEqual(r1["pid"], r2["pid"])
                p_default = engine_worker._channels["default"].worker.process
                p_bulk = engine_worker._channels["bulk"].worker.process
                pool = concurrent.futures.ThreadPoolExecutor(1)
                try:
                    with engine_worker.stopped():
                        self.assertIsNotNone(p_default.poll())
                        self.assertIsNotNone(p_bulk.poll())
                        fut = pool.submit(engine.invoke, {"tag": "after"}, 5, "bulk")
                        time.sleep(0.05)
                        self.assertFalse(fut.done())
                    self.assertEqual(fut.result(timeout=5)["tag"], "after")
                finally:
                    pool.shutdown(wait=True)

    def test_four_mib_frame_limit(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "fixture"
            path.touch()
            p1, p2, p3 = self._mock_env(path)
            with p1, p2, p3:
                # > 64 KiB and well under 4 MiB succeeds over pipe.
                big = {"tag": "big", "pad": "x" * (128 * 1024)}
                res = engine.invoke(big, channel="bulk")
                self.assertEqual(res["tag"], "big")
                self.assertGreater(res["size"], 128 * 1024)
                # > 4 MiB raises ValueError before sending.
                too_big = {"pad": "x" * (4 * 1024 * 1024 + 16)}
                with self.assertRaises(ValueError):
                    engine_worker.call(path, (path, 0, 0), too_big, 5, channel="bulk")


class FallbackWave3Tests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.out = self.root / "output"
        self.out.mkdir()
        ctx = patch.object(sandbox, "real_user_directory", return_value=str(self.root))
        ctx.start()
        self.addCleanup(ctx.stop)
        index._tag_jobs.clear()
        index._pending.clear()
        index._text.clear()
        index._used = 0
        engine._probe.cache_clear()

    def _search(self, **args):
        res = index.search(str(self.out), args)
        while res["progress"]:
            args["cursor"] = res["cursor"]
            res = index.search(str(self.out), args)
        return res

    def test_gallery_index_falls_back_when_missing_or_lacking_op_and_sends_only_misses(self):
        graph = {
            "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "base.safetensors"}},
            "2": {"class_type": "KSampler", "inputs": {"sampler_name": "euler", "positive": ["3", 0], "negative": ["4", 0]}},
            "3": {"class_type": "CLIPTextEncode", "inputs": {"text": "sunset beach, warm"}},
            "4": {"class_type": "CLIPTextEncode", "inputs": {"text": "blur"}},
        }
        p1 = self.out / "one.png"
        p1.write_bytes(_png(512, 768, [(b"tEXt", b"prompt\0" + json.dumps(graph).encode())]))
        missing = self.root / "absent.exe"

        with patch.object(engine, "ENGINE", missing), patch.object(engine, "cached_engine", return_value=None):
            res = self._search(filters={"positive": ["sunset"], "sampler": ["euler"]})
            self.assertEqual(res["total"], 1)

        # Simulate an older p2 binary that lacks gallery_facts.
        old_bin = self.root / "old.exe"
        old_bin.touch()
        with patch.object(engine, "ENGINE", old_bin), \
                patch.object(engine, "cached_engine", return_value=None), \
                patch.object(engine, "_invoke", return_value={"protocol_version": 2, "modes": ["serve"], "ops": ["kept_all"]}):
            engine._probe.cache_clear()
            p2 = self.out / "two.png"
            p2.write_bytes(_png(512, 512, [(b"tEXt", b"prompt\0" + json.dumps(graph).encode())]))
            res = self._search(filters={"shape": ["square"], "models": ["base"]}, refresh=True)
            self.assertEqual(res["total"], 1)

        # Verify only cache-miss rows are dispatched when gallery_facts is advertised.
        calls = []

        def fake_native_or(native, fallback, *, op=None):
            if op == "gallery_facts":
                calls.append(op)
                return native()
            return fallback()

        def fake_invoke(payload, timeout=120, channel="default"):
            calls.append((channel, [os.path.basename(i["path"]) for i in payload["items"]], payload["needs_text"]))
            return {"results": [{"uid": i["uid"], "ok": False, "search_record": None} for i in payload["items"]]}

        p3 = self.out / "three.png"
        p3.write_bytes(_png(640, 480, [(b"tEXt", b"prompt\0" + json.dumps(graph).encode())]))
        with patch.object(engine, "native_or", side_effect=fake_native_or), \
                patch.object(engine, "invoke", side_effect=fake_invoke):
            res = self._search(filters={"shape": ["wide"], "positive": ["sunset"]}, refresh=True)
            self.assertEqual(res["total"], 1)
            self.assertEqual(calls, ["gallery_facts", ("bulk", ["three.png"], True)])

            # Warm cache hit must not dispatch to Rust again.
            calls.clear()
            res2 = self._search(filters={"shape": ["wide"], "positive": ["sunset"]})
            self.assertEqual(res2["total"], 1)
            self.assertEqual(calls, [])

        # rate_batch fallback + miss-only dispatch.
        p4 = self.out / "four.png"
        p4.write_bytes(_png(320, 320, [(b"tEXt", b"prompt\0" + json.dumps(graph).encode())]))
        rows = [
            (media_ratings.key(str(p3)), str(p3), {"filename": p3.name, "stamp": media_ratings.stamp(p3.stat()), "manual": "unknown"}),
            (media_ratings.key(str(p4)), str(p4), {"filename": p4.name, "stamp": media_ratings.stamp(p4.stat()), "manual": "unknown"}),
        ]
        policy = rating_rules.Policy()
        calls.clear()
        with patch.object(engine, "native_or", side_effect=fake_native_or), \
                patch.object(engine, "invoke", side_effect=fake_invoke):
            index.rate_batch(rows, policy, str(self.out))
        self.assertEqual(calls, ["gallery_facts", ("bulk", ["four.png"], False)])

    def test_model_catalog_falls_back_when_unavailable_or_incomplete(self):
        lora_dir = self.root / "loras"
        (lora_dir / "style").mkdir(parents=True)
        (lora_dir / "style" / "a.safetensors").write_bytes(b"m")
        groups = {
            "mode": "abstract",
            "groups": [
                {
                    "group_id": "loras", "mode": "abstract", "order": 0, "label": "loras",
                    "roots": [
                        {"type": "loras", "path_idx": 0, "basename": "loras", "parent": str(self.root), "base_dir": str(lora_dir)},
                        {"type": "loras", "path_idx": 1, "basename": "loras", "parent": str(self.root), "base_dir": str(lora_dir)},
                        {"type": "loras", "path_idx": 2, "basename": "missing", "parent": str(self.root), "base_dir": str(self.root / "missing")},
                    ],
                }
            ],
        }
        expected = model_catalog._folder_tree(str(lora_dir))

        # Incomplete trees response triggers clean fallback to _folder_tree.
        with patch.object(model_catalog, "get_active_model_groups", return_value=groups), \
                patch.object(engine, "native_or", return_value={"trees": {}}):
            payload = model_catalog._collect_folders()
            self.assertEqual(payload["folders"][0]["roots"][0]["folders"], expected)

        # Deduplicates unique existing roots and uses bulk channel + MODEL_EXTENSIONS.
        seen = {}

        def fake_invoke(req, timeout=120, channel="default"):
            seen["req"] = req
            seen["channel"] = channel
            return {"trees": {str(lora_dir): expected}}

        with patch.object(model_catalog, "get_active_model_groups", return_value=groups), \
                patch.object(engine, "native_or", side_effect=lambda n, f, *, op=None: n() if op == "folder_trees" else f()), \
                patch.object(engine, "invoke", side_effect=fake_invoke), \
                patch.object(model_catalog, "_folder_tree", side_effect=lambda d: {} if d.endswith("missing") else (_ for _ in ()).throw(AssertionError("should use native"))):
            payload = model_catalog._collect_folders()
        self.assertEqual(seen["channel"], "bulk")
        self.assertEqual(seen["req"]["roots"], [str(lora_dir)])
        self.assertEqual(seen["req"]["extensions"], list(MODEL_EXTENSIONS))
        self.assertEqual(payload["folders"][0]["roots"][0]["folders"], expected)
        self.assertEqual(payload["folders"][0]["roots"][1]["folders"], expected)


class ParityWave3Tests(unittest.TestCase):
    def tearDown(self):
        engine_worker.close()

    @unittest.skipUnless(_engine_has_op("gallery_facts"), "amb-engine binary without gallery_facts")
    def test_gallery_facts_parity_with_python(self):
        digest = "a1b2c3d4" * 8
        comfy_prompt = {
            "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "set\\Anima.gguf"}},
            "2": {"class_type": "KSampler", "inputs": {"sampler_name": "dpmpp_2m", "positive": ["3", 0], "negative": ["4", 0]}},
            "3": {"class_type": "CLIPTextEncode", "inputs": {"text": "(Winter_Street:1.1), 银色, silver"}},
            "4": {"class_type": "CLIPTextEncode", "inputs": {"text": "foggy"}},
            "5": {"class_type": "Power Lora Loader", "inputs": {
                "lora_1": {"on": True, "lora": "sub\\Ink.safetensors"},
                "lora_2": {"on": False, "lora": "Off.safetensors"},
            }},
        }
        workflow_only = {
            "nodes": [
                {"id": 1, "type": "CheckpointLoaderSimple", "widgets_values": ["wf.ckpt"]},
                {"id": 2, "type": "CLIPTextEncode", "widgets_values": ["forest"]},
                {"id": 3, "type": "KSampler", "inputs": [{"name": "positive", "link": 10}], "widgets_values": [0, "", 20, 7, "euler"]},
            ],
            "links": [[10, 2, 0, 3, 0, "CONDITIONING"]],
            "extra": {"anomalous_hashes": {"1_wf.ckpt": {"hash": digest.upper()}}},
        }
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            files = {
                "comfy.png": _png(620, 940, [
                    (b"tEXt", b"prompt\0" + json.dumps(comfy_prompt).encode()),
                    (b"tEXt", b"workflow\0" + json.dumps({"extra": {"anomalous_hashes": {"1_Anima.gguf": {"hash": digest}}}}).encode()),
                ]),
                "workflow.png": _png(800, 600, [(b"tEXt", b"workflow\0" + json.dumps(workflow_only).encode())]),
                "a1111.png": _png(512, 768, [(b"tEXt", b"parameters\0starry night <lora:art:0.8>\nNegative prompt: clouds\nSteps: 20, Sampler: DPM++ 2M, Model: dream")]),
                "ztxt.png": _png(300, 400, [(b"zTXt", b"prompt\0\0" + zlib.compress(json.dumps(comfy_prompt).encode()))]),
                "photo.jpg": _jpeg(1024, 768),
                "pic.webp": _webp_vp8x(640, 480),
                "anim.gif": _gif(256, 128),
                "corrupt.png": b"\x89PNG\r\n\x1a\nbroken",
            }
            for name, raw in files.items():
                (root / name).write_bytes(raw)
            items = [{"uid": name, "path": str(root / name)} for name in files]
            reply = engine.invoke({"op": "gallery_facts", "items": items, "needs_text": True}, channel="bulk")
            by_uid = {row["uid"]: row for row in reply["results"]}
            for name in files:
                p = str(root / name)
                py_facts, py_text = fields.read(p)
                rs_item = by_uid[name]
                self.assertTrue(rs_item["ok"], f"{name} returned ok=False")
                rs_facts, rs_text = index._from_native(rs_item, p, True)
                self.assertEqual(rs_facts, py_facts, f"facts mismatch on {name}")
                if name.endswith(".png"):
                    for key in ("positive", "negative", "hashes", "models", "types"):
                        self.assertEqual(rs_text[key], py_text[key], f"text[{key}] mismatch on {name}")
                    # Verify search term helper works seamlessly with Rust search_record.
                    self.assertEqual(
                        image_search._term_matches(digest[:10], rs_text, {digest[:10]: set()}),
                        image_search._term_matches(digest[:10], py_text, {digest[:10]: set()}),
                    )
                else:
                    self.assertEqual(rs_text, py_text)

    @unittest.skipUnless(_engine_has_op("folder_trees"), "amb-engine binary without folder_trees")
    def test_folder_trees_parity_with_python(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "models"
            (root / "sub" / "deep").mkdir(parents=True)
            (root / "empty").mkdir(parents=True)
            (root / ".amb").mkdir(parents=True)
            (root / "top.safetensors").write_bytes(b"a")
            (root / "sub" / "q.GGUF").write_bytes(b"b")
            (root / "sub" / "note.txt").write_bytes(b"c")
            (root / "sub" / "deep" / "up.pth").write_bytes(b"d")
            (root / ".amb" / "side.safetensors").write_bytes(b"e")
            py_tree = model_catalog._folder_tree(str(root))
            reply = engine.invoke(
                {"op": "folder_trees", "roots": [str(root)], "extensions": list(MODEL_EXTENSIONS)},
                channel="bulk",
            )
            self.assertEqual(reply["trees"][str(root)], py_tree)


if __name__ == "__main__":
    unittest.main()
