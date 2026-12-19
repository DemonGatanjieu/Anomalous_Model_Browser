"""Regression tests for backend audit fixes across privacy, sandbox, caching, Windows paths, and media."""
import asyncio
import json
import os
import struct
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

from aiohttp.test_utils import make_mocked_request
from PIL import Image

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1]), str(PLUGIN / "tests")]

from api import (  # noqa: E402
    ai_model_choice,
    ai_privacy,
    ai_sealed,
    ai_sealed_models,
    ai_tasks,
    ai_toolbox_catalog,
    gallery_routes,
    local_guard,
    mcp_model_use,
    mcp_server,
    mcp_tools,
    media_routes,
    media_veils,
    metadata,
    model_placement,
    sandbox,
    scanner,
    usage_ledger,
)
from model_identity import USER_INFO_SUFFIX  # noqa: E402
import test_mcp  # noqa: E402,F401


def _safetensors():
    raw = json.dumps({"lora_unet_a.lora_down.weight": {"dtype": "F16", "shape": [4, 4], "data_offsets": [0, 0]}}).encode()
    return struct.pack("<Q", len(raw)) + raw


class HiddenWordPacksPrivacyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(os.path.realpath(self.temp.name), "loras")
        self.root.mkdir()
        (self.root / "secretlora.safetensors").write_bytes(_safetensors())
        (self.root / "secretlora.civitai.info").write_text(json.dumps({
            "name": "v1", "model": {"name": "SecretLora"}, "modelId": 11, "id": 22,
            "baseModel": "SDXL", "trainedWords": ["civitaitrig"],
        }), encoding="utf-8")
        (self.root / f"secretlora{USER_INFO_SUFFIX}").write_text(json.dumps({
            "format": 1,
            "ai_name": "hidden",
            "prompt_words": "secretword1, secretword2",
            "prompt_weight": 0.75,
            "prompt_packs": [
                {"name": "SecretPackOne", "words": "secretword1, secretword2", "weight": 0.75},
                {"name": "SecretPackTwo", "words": "secretoutfit, redlace", "weight": 0.6},
            ],
        }), encoding="utf-8")
        self.model_id = "loras:0:secretlora.safetensors"
        self.library = [{"id": self.model_id, "name": "SecretLora - v1", "file": "secretlora.safetensors", "ai_name": "hidden"}]
        ai_tasks._tasks, ai_tasks._current = None, {}
        for patch in (
            mock.patch.object(mcp_tools, "resolve_folder_subdir", side_effect=lambda t, i, s: (str(self.root), str(self.root / s.strip("/")))),
            mock.patch.object(ai_model_choice, "_path", lambda: os.path.join(self.temp.name, "ai_model_choice.json")),
            mock.patch.object(ai_privacy, "_path", lambda: os.path.join(self.temp.name, "ai_privacy.json")),
            mock.patch.object(ai_sealed_models, "_library", side_effect=lambda: self.library),
            mock.patch.object(ai_toolbox_catalog, "models", side_effect=lambda fresh=False: self.library),
            mock.patch.object(mcp_model_use, "_about", side_effect=lambda ctx, model, *args: model),
            mock.patch.object(mcp_model_use.model_advice, "author_examples", return_value={}),
            mock.patch.object(mcp_model_use.model_guide, "usage", return_value={}),
        ):
            patch.start()
            self.addCleanup(patch.stop)
        ai_model_choice._note_chosen()
        self.task = ai_tasks.begin_task("test", "pack-privacy", new_task=True)["id"]

    def _raw_detail(self):
        detail, extra = mcp_model_use.get_model({"base_url": "http://127.0.0.1:1"}, self.model_id)
        return {"content": [{"type": "text", "text": json.dumps(detail)}, *extra], "structuredContent": detail}

    def test_hidden_lora_word_packs_are_sealed_in_non_private_and_private_tasks(self):
        for private in (False, True):
            ai_privacy.set_private(self.task, private)
            out = ai_privacy.guard(self._raw_detail(), private, self.task, {}, "get_model")
            dumped = json.dumps(out)
            for secret in ("secretword1", "secretword2", "SecretPackOne", "SecretPackTwo", "secretoutfit", "redlace", "civitaitrig"):
                self.assertNotIn(secret, dumped, f"leaked {secret!r} when private={private}")
            data = out["structuredContent"]
            self.assertRegex(data["user_prompt_words"], r"^\[P\d+\]$")
            self.assertEqual(len(data["user_word_packs"]), 2)
            for pack in data["user_word_packs"]:
                self.assertRegex(pack["name"], r"^\[P\d+\]$")
                self.assertRegex(pack["words"], r"^\[P\d+\]$")

    def test_words_of_includes_custom_prompt_words_and_packs(self):
        words = ai_model_choice.words_of([self.model_id])[self.model_id]
        for expected in ("secretword1", "secretword2", "secretoutfit", "redlace"):
            self.assertIn(expected, words)

    def test_choose_acquires_model_edit_lock(self):
        entered = []

        class RecordingLock:
            def __enter__(self):
                entered.append("enter")
                return self

            def __exit__(self, *args):
                entered.append("exit")

        with mock.patch.object(ai_model_choice, "model_edit_lock", RecordingLock()):
            ai_model_choice.choose(self.model_id, name="hidden")
        self.assertEqual(entered, ["enter", "exit"])


class SandboxAndLedgerTests(unittest.TestCase):
    def test_move_model_refuses_while_sandbox_is_on(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(os.path.realpath(tmp))
            src = root / "controlnet" / "a.safetensors"
            src.parent.mkdir()
            src.write_bytes(_safetensors())
            (root / "model_patches").mkdir()
            with mock.patch.object(sandbox, "_on", [True]):
                with self.assertRaises(ValueError):
                    model_placement.move({"type": "controlnet", "root": 0, "rel": "a.safetensors",
                                          "to_type": "model_patches", "to_root": 0, "to_rel": "a.safetensors"})
                with mock.patch.object(mcp_tools, "_resolve_model", return_value=("controlnet", 0, str(src.parent), str(src))), \
                        mock.patch.object(mcp_model_use.model_placement, "one", return_value={}), \
                        mock.patch.object(mcp_model_use.model_placement, "belongs", return_value=None), \
                        mock.patch.object(mcp_model_use, "import_types", return_value=("controlnet", "model_patches")), \
                        mock.patch.object(mcp_model_use.model_placement, "home_for", return_value={"type": "model_patches", "root": 0, "rel": "a.safetensors"}), \
                        mock.patch.object(mcp_model_use.folder_paths, "get_folder_paths", return_value=[str(root / "model_patches")]):
                    with self.assertRaises(mcp_tools.ToolError):
                        mcp_model_use.move_model({"base_url": "http://127.0.0.1:1"}, "controlnet:0:a.safetensors", "model_patches")
            self.assertTrue(src.is_file())

    def test_usage_ledger_stale_timer_cannot_write_into_switched_store(self):
        with tempfile.TemporaryDirectory() as tmp:
            real_user = Path(tmp) / "real"
            sandbox_user = Path(tmp) / "sandbox"
            (real_user / "anomalous").mkdir(parents=True)
            (sandbox_user / "anomalous").mkdir(parents=True)
            active = [str(real_user)]
            usage_ledger._ledger = None
            usage_ledger._timer = None
            with mock.patch.object(usage_ledger.sandbox, "home", side_effect=lambda _: active[0]), \
                    mock.patch.object(usage_ledger.folder_paths, "get_user_directory", return_value=str(real_user)):
                usage_ledger._note({"KSampler"}, set(), 100.0, opened=False)
                stale_gen = usage_ledger._gen
                usage_ledger.flush_and_forget()
                active[0] = str(sandbox_user)
                usage_ledger._save(stale_gen)
                self.assertTrue((real_user / "anomalous" / "usage_ledger.json").is_file())
                self.assertFalse((sandbox_user / "anomalous" / "usage_ledger.json").exists())


class VeilHistoryAndMetadataTests(unittest.TestCase):
    def test_get_model_recent_outputs_filters_hidden_veils(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(os.path.realpath(tmp)) / "output"
            out_dir.mkdir()
            (out_dir / "hidden.png").write_bytes(b"h")
            (out_dir / "visible.png").write_bytes(b"v")
            detail = {"model_id": "loras:0:a.safetensors", "type": "loras", "base_model": "", "trigger_words": [], "sha256": ""}
            veils = {"items": {"output:hidden.png": "hide"}, "modelTags": {}, "galleryTags": {}}
            with mock.patch.object(mcp_model_use.folder_paths, "get_output_directory", return_value=str(out_dir)), \
                    mock.patch.object(media_veils, "state", return_value=veils), \
                    mock.patch.object(mcp_tools, "_model_detail", return_value=(dict(detail), [])), \
                    mock.patch.object(mcp_tools, "_resolve_model", return_value=("loras", 0, tmp, os.path.join(tmp, "a.safetensors"))), \
                    mock.patch.object(mcp_tools, "get_metadata", return_value={}), \
                    mock.patch.object(mcp_model_use, "_about", side_effect=lambda ctx, model, *args: model), \
                    mock.patch.object(mcp_model_use.model_advice, "author_examples", return_value={}), \
                    mock.patch.object(mcp_model_use.model_guide, "usage", return_value={}), \
                    mock.patch.object(mcp_model_use.model_history, "history_page", return_value={
                        "total": 2, "skipped": 0, "images": [{"subfolder": "", "filename": "hidden.png"}, {"subfolder": "", "filename": "visible.png"}],
                    }), \
                    mock.patch.object(mcp_model_use, "native_or", return_value={
                        "recent_outputs": {"total": 2, "images": ["hidden.png", "visible.png"]},
                        "related_combos": {"total": 0, "combos": []},
                    }):
                single, _ = mcp_model_use.get_model({"base_url": "http://127.0.0.1:1"}, "loras:0:a.safetensors", recent_outputs=True)
                self.assertEqual(single["recent_outputs"]["images"], ["visible.png"])
                self.assertEqual(single["recent_outputs"]["total"], 1)
                both, _ = mcp_model_use.get_model({"base_url": "http://127.0.0.1:1"}, "loras:0:a.safetensors", recent_outputs=True, related_combos=True)
                self.assertEqual(both["recent_outputs"]["images"], ["visible.png"])
                self.assertEqual(both["recent_outputs"]["total"], 1)

    def test_metadata_signature_tracks_symlink_target_sidecar(self):
        with tempfile.TemporaryDirectory() as tmp:
            real_dir = Path(tmp) / "real"
            link_dir = Path(tmp) / "link"
            real_dir.mkdir()
            link_dir.mkdir()
            target_model = real_dir / "m.safetensors"
            target_info = real_dir / "m.civitai.info"
            link_model = link_dir / "m.safetensors"
            target_model.write_bytes(_safetensors())
            target_info.write_text(json.dumps({"name": "Old"}), encoding="utf-8")
            with mock.patch.object(metadata.os.path, "islink", side_effect=lambda p: os.path.normcase(p) == os.path.normcase(str(link_model))), \
                    mock.patch.object(metadata.os.path, "realpath", side_effect=lambda p: str(target_model) if os.path.normcase(p) == os.path.normcase(str(link_model)) else p):
                link_model.write_bytes(_safetensors())
                sig1 = metadata._metadata_signature(str(link_model))
                target_info.write_text(json.dumps({"name": "NewerName"}), encoding="utf-8")
                sig2 = metadata._metadata_signature(str(link_model))
                self.assertNotEqual(sig1, sig2)


class ScannerMediaAndHeaderGuardTests(unittest.TestCase):
    def test_scan_scope_flags_handles_cross_drive_and_case_diff(self):
        with mock.patch.object(scanner.os.path, "relpath", side_effect=ValueError("different mount")):
            self.assertEqual(scanner._scan_scope_flags("C:\\models", "D:\\ext"), ["--model-root", "C:\\models", "--scoped"])
        self.assertEqual(scanner._scan_scope_flags("C:\\Models", "c:\\models"), [])

    def test_video_poster_timeout_returns_none(self):
        with tempfile.TemporaryDirectory() as tmp:
            video = Path(tmp) / "clip.mp4"
            video.write_bytes(b"fake")
            with mock.patch.object(media_routes.folder_paths, "get_user_directory", return_value=tmp), \
                    mock.patch.object(media_routes.subprocess, "run", side_effect=subprocess.TimeoutExpired(["py"], 30)):
                self.assertIsNone(media_routes._build_video_poster(str(video)))

    def test_picture_size_reads_webp_header_past_pillow_limit(self):
        with tempfile.TemporaryDirectory() as tmp:
            pic = Path(tmp) / "big.webp"
            Image.new("RGB", (64, 48), (10, 20, 30)).save(pic, format="WEBP")
            with mock.patch.object(Image, "MAX_IMAGE_PIXELS", 10):
                self.assertEqual(media_routes.picture_size(str(pic)), (64, 48))

    def test_output_preview_runs_picture_size_off_event_loop(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            pic = out / "a.png"
            Image.new("RGB", (64, 64)).save(pic)
            threads = []
            real_size = gallery_routes.picture_size

            def track(path):
                threads.append(threading.get_ident())
                return real_size(path)

            main_tid = threading.get_ident()
            with mock.patch.object(gallery_routes.folder_paths, "get_output_directory", return_value=str(out)), \
                    mock.patch.object(gallery_routes, "picture_size", side_effect=track):
                req = make_mocked_request("GET", "/anomalous/output_preview?filename=a.png&info=1")
                resp = asyncio.run(gallery_routes.api_output_preview(req))
            self.assertEqual(resp.status, 200)
            self.assertTrue(threads and all(tid != main_tid for tid in threads))

    def test_malformed_host_and_origin_headers_return_false(self):
        class _T:
            def get_extra_info(self, name, default=None):
                return ("127.0.0.1", 8188)

        bad_host = make_mocked_request("POST", "/anomalous/save_config", headers={"Host": "localhost]"}, transport=_T())
        self.assertFalse(local_guard.is_local(bad_host))
        bad_origin = make_mocked_request("POST", "/anomalous/mcp", headers={"Host": "127.0.0.1:8188", "Origin": "http://[bad"}, transport=_T())
        self.assertFalse(mcp_server._origin_ok(bad_origin))


if __name__ == "__main__":
    unittest.main()
