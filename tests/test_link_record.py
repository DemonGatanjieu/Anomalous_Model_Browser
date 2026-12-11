"""Fill in from a link: what is kept beside the model, what of the user's is never touched, the
fingerprint check, the routes, and a later scan keeping it. No network: pages and pictures faked."""
import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

import isolated_layout  # noqa: E402,F401 - side files beside the model, whatever this computer chose
import scraper  # noqa: E402
from api import link_fetch, link_guard, link_record, metadata as metadata_module  # noqa: E402
from api.metadata import get_metadata  # noqa: E402

PNG = b"\x89PNG\r\n\x1a\n" + b"\1" * 40
SHA_LOCAL = "a" * 64
SHA_OTHER = "b" * 64


def page(sha=SHA_LOCAL, site="modelscope"):
    """A preview's page (link_modelscope.read_record's shape)."""
    found = {"site": site, "page": "https://www.modelscope.cn/models/o/n", "name": "3D 风格", "kind": "LoRA",
             "description": "<p>推荐权重 0.8</p>", "hint": "推荐权重 0.8",
             "versions": [{"key": "2", "name": "st2000", "base": "Qwen 2.1", "trigger": ["3D"],
                           "images": ["https://resources.modelscope.cn/cover-images/b.png"],
                           "files": [{"name": "st2000.safetensors", "sha256": sha, "size": 99}]}]}
    if site == "civitai":
        found["page"] = "https://civitai.com/models/77"
        found["records"] = {"2": {"id": 2, "modelId": 77, "name": "v2", "baseModel": "Illustrious", "trainedWords": ["glow"],
                                  "model": {"name": "Glow", "type": "LORA"}, "description": "<p>Glow</p>",
                                  "files": [{"name": "glow.safetensors", "sizeKB": 1, "hashes": {"SHA256": sha.upper()}}]}}
    return found


def write(path, data):
    Path(path).write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


class Request(dict):
    def __init__(self, body=None, query=None):
        super().__init__()
        self.body, self.query = body, query or {}

    async def json(self):
        return self.body


class RecordTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.dir = Path(self.temp.name)
        self.model = self.dir / "m.safetensors"
        self.model.write_bytes(b"model bytes")
        self.base = str(self.dir / "m")
        metadata_module.clear_metadata_cache()
        hashed = mock.patch.object(link_record, "known_hash", side_effect=lambda _p: self.local_hash)
        hashed.start()
        self.addCleanup(hashed.stop)
        self.local_hash = SHA_LOCAL

    def tearDown(self):
        self.temp.cleanup()

    def apply(self, found=None, choices=None, confirmed=False, picture=PNG):
        with mock.patch.object(link_guard, "get_picture", return_value=(picture, ".png")) as fetched:
            result = link_record.apply(str(self.model), found or page(), "2", choices or {}, confirmed)
        metadata_module.clear_metadata_cache()
        return result, fetched

    def test_fallback_cover_and_clear_preserve_user_layer(self):
        found = page()
        found["versions"][0]["images"].append("https://www.modelscope.cn/still.png")
        user = {"custom_name": "mine", "custom_notes": "notes", "ai_note": "ai", "prompt_packs": [{"words": "ink"}],
                "source_url": "https://huggingface.co/demo/ink"}
        write(self.base + ".anomalous.json", user)
        with mock.patch.object(link_guard, "get_picture", side_effect=[link_guard.Unreachable("too_big"), (PNG, ".png")]):
            result = link_record.apply(str(self.model), found, "2", {"cover": 0, "source_url": True})
        self.assertEqual((result["cover"], result["cover_index"], result["cover_reason"]), ("new", 1, "too_big"))
        before = Path(self.base + ".anomalous.json").read_bytes()
        self.assertEqual(get_metadata(str(self.model))["source_urls"], [found["page"], user["source_url"]])
        # A legacy Civitai record beside the primary must not reappear after clearing.
        write(self.base + ".civitai.info", {"id": 7, "modelId": 2, "trainedWords": ["stale"]})
        link_record.clear_fetched(str(self.model))
        meta = get_metadata(str(self.model))
        self.assertEqual(meta["info_source"], "local")
        self.assertFalse(meta["trainedWords"])
        self.assertEqual(Path(self.base + ".anomalous.json").read_bytes(), before)
        self.assertEqual(Path(self.base + ".preview.png").read_bytes(), PNG)
        self.assertEqual(self.model.read_bytes(), b"model bytes")

    def test_switching_main_record_keeps_an_earlier_active_page(self):
        self.apply(page(site="civitai"), choices={"cover": -1})
        self.apply(page(), choices={"cover": -1, "source_url": True})
        meta = get_metadata(str(self.model))
        self.assertEqual(meta["link_site"], "modelscope")
        self.assertEqual(meta["source_urls"], [page()["page"], page(site="civitai")["page"]])
        self.assertFalse(meta["civitai_url"])

    def test_failed_user_write_restores_previous_primary_record(self):
        old = {"name": "original", "modelId": 4}
        write(self.base + ".info", old)
        store = link_record.atomic_write_json
        def fail_user(path, value):
            if path.endswith(".anomalous.json"):
                raise OSError("Disk full")
            store(path, value)
        with mock.patch.object(link_record, "atomic_write_json", side_effect=fail_user):
            with self.assertRaises(OSError):
                self.apply(choices={"source_url": True, "cover": 0})
        self.assertEqual(read(self.base + ".info"), old)
        self.assertFalse(Path(self.base + ".preview.png").exists())

    def test_the_fingerprint_check(self):
        files = [{"name": "a", "sha256": SHA_OTHER.upper(), "size": 5}, {"name": "b", "sha256": SHA_LOCAL, "size": 11}]
        self.assertEqual(link_record.check(SHA_LOCAL, 11, files), {"state": "match", "file": "b"})
        self.assertEqual(link_record.check(SHA_LOCAL, 11, files[:1]), {"state": "mismatch", "file": "a"})
        self.assertEqual(link_record.check("", 11, files), {"state": "size", "file": "b"})
        self.assertEqual(link_record.check("", 12, files), {"state": "unknown", "file": ""})
        self.assertEqual(link_record.check(SHA_LOCAL, 12, [{"name": "x", "sha256": "", "size": 0}]), {"state": "unknown", "file": ""})
        found = page()
        found["versions"].insert(0, {**found["versions"][0], "key": "9", "files": []})
        self.assertEqual(link_record.chosen_key(found, SHA_LOCAL, 11), "2")  # the version holding the file
        self.assertEqual(link_record.chosen_key(found, "", 11), "9")

    def test_an_unmatched_model_gets_the_pages_facts_and_cover(self):
        write(self.base + ".info", {"id": -1, "modelId": -1, "name": "m", "files": [{"hashes": {"SHA256": SHA_LOCAL}}],
                                    "anomalous_unmatched_reason": "not_found"})
        result, fetched = self.apply(choices={"cover": 0, "source_url": True, "notes": "触发词：3D"})
        self.assertEqual((result["check"]["state"], result["cover"]), ("match", "new"))
        fetched.assert_called_once_with("https://resources.modelscope.cn/cover-images/b.png")
        meta = get_metadata(str(self.model))
        self.assertEqual((meta["info_source"], meta["link_site"], meta["link_check"]), ("link", "modelscope", "match"))
        self.assertEqual(meta["link_url"], "https://www.modelscope.cn/models/o/n")
        self.assertEqual((meta["name"], meta["baseModel"], meta["trainedWords"]), ("3D 风格 - st2000", "Qwen 2.1", ["3D"]))
        self.assertEqual((meta["hash"], meta["civitai_url"]), (SHA_LOCAL, ""))
        self.assertEqual((meta["source_url"], meta["custom_notes"]), ("https://www.modelscope.cn/models/o/n", "触发词：3D"))
        self.assertEqual(Path(self.base + ".preview.png").read_bytes(), PNG)
        info = read(self.base + ".info")
        self.assertEqual(info["files"][0]["hashes"]["SHA256"], SHA_LOCAL.upper())
        self.assertEqual(len(info["anomalous_cover_sha256"]), 64)  # the picture is the page's, not the user's
        self.assertFalse(link_record.local_state(str(self.model))["cover_custom"])

    def test_the_users_own_words_and_cover_stay(self):
        write(self.base + ".anomalous.json", {"format": 1, "custom_name": "我的名字", "custom_notes": "我的备注", "ai_note": "画猫"})
        Path(self.base + ".preview.png").write_bytes(b"my own picture")
        result, fetched = self.apply(choices={"cover": 0, "notes": "触发词：3D", "source_url": False})
        self.assertEqual((result["cover"], result["user"]), ("kept", []))
        fetched.assert_not_called()
        meta = get_metadata(str(self.model))
        self.assertEqual((meta["custom_name"], meta["custom_notes"], meta["ai_note"], meta["source_url"]), ("我的名字", "我的备注", "画猫", ""))
        self.assertEqual(Path(self.base + ".preview.png").read_bytes(), b"my own picture")
        # Ticked: the page's name shows and its picture becomes the cover; the old cover is kept aside.
        result, _fetched = self.apply(choices={"cover": 0, "replace_cover": True, "use_name": True})
        self.assertEqual((result["cover"], result["user"]), ("new", ["custom_name"]))
        meta = get_metadata(str(self.model))
        self.assertEqual((meta["custom_name"], meta["custom_notes"], meta["ai_note"]), ("", "我的备注", "画猫"))
        self.assertEqual(Path(self.base + ".preview.png").read_bytes(), PNG)
        kept = list((self.dir / ".amb" / "amb-next-covers").rglob("m.preview.png"))
        self.assertEqual([path.read_bytes() for path in kept], [b"my own picture"])

    def test_another_files_page_needs_a_yes(self):
        self.local_hash = SHA_OTHER
        with self.assertRaises(link_record.LinkError) as caught:
            self.apply()
        self.assertEqual(caught.exception.args[0], "mismatch")
        self.assertFalse(Path(self.base + ".info").exists())
        result, _fetched = self.apply(confirmed=True)
        self.assertEqual(result["check"]["state"], "mismatch")
        info = read(self.base + ".info")
        self.assertEqual((info["files"], info["anomalous_link"]["check"]), ([], "mismatch"))  # the page's file is not this one
        self.assertEqual(info["anomalous_file_identity"]["value"], SHA_OTHER)
        self.assertEqual(get_metadata(str(self.model))["hash"], SHA_OTHER)

    def test_a_civitai_page_reads_as_matched_and_unknown_files_are_said_so(self):
        self.local_hash = ""
        result, _fetched = self.apply(page(site="civitai"), choices={"cover": -1})
        self.assertEqual((result["check"]["state"], result["cover"]), ("unknown", "none"))
        meta = get_metadata(str(self.model))
        self.assertEqual((meta["info_source"], meta["link_site"], meta["civitai_url"]), ("civitai", "civitai", "https://civitai.com/models/77?modelVersionId=2"))
        self.assertEqual(meta["link_url"], "https://civitai.com/models/77")
        self.assertEqual(meta["trainedWords"], ["glow"])

    def test_a_cover_that_fails_leaves_the_rest_saved(self):
        with mock.patch.object(link_guard, "get_picture", side_effect=link_guard.Unreachable("timeout")):
            result = link_record.apply(str(self.model), page(), "2", {"cover": 0}, False)
        self.assertEqual(result["cover"], "failed")
        self.assertTrue(Path(self.base + ".info").exists())

    def test_an_unreadable_user_file_stops_everything(self):
        Path(self.base + ".anomalous.json").write_text("{broken", encoding="utf-8")
        with self.assertRaises(link_record.LinkError):
            self.apply()
        self.assertFalse(Path(self.base + ".info").exists())

    def test_a_scan_that_finds_nothing_keeps_what_the_link_filled_in(self):
        self.apply()
        before = read(self.base + ".info")
        with mock.patch.object(sys, "argv", ["scraper.py", str(self.dir), "--force-overwrite"]), \
                mock.patch.object(scraper, "fetch_civitai_info", return_value=None), \
                mock.patch.object(scraper, "calculate_sha256", return_value=SHA_LOCAL), \
                mock.patch.object(scraper.urllib.request, "urlopen", side_effect=OSError("no network in tests")):
            scraper.main()
        self.assertEqual(read(self.base + ".info"), before)


class RouteTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.model = Path(self.temp.name) / "m.safetensors"
        self.model.write_bytes(b"model bytes")
        link_fetch._kept.clear()
        located = mock.patch.object(link_fetch, "_model_path", side_effect=lambda data: str(self.model))
        located.start()
        self.addCleanup(located.stop)
        hashed = mock.patch.object(link_record, "known_hash", return_value=SHA_LOCAL)
        hashed.start()
        self.addCleanup(hashed.stop)

    def tearDown(self):
        self.temp.cleanup()

    def call(self, handler, body=None, query=None):
        response = asyncio.run(handler(Request(body, query)))
        return response.status, (json.loads(response.body) if response.content_type == "application/json" else response.body)

    def test_preview_then_apply(self):
        with mock.patch.dict(link_fetch.READERS, modelscope=lambda link: page()):
            status, shown = self.call(link_fetch.api_preview, {"url": "https://modelscope.cn/models/o/n/files", "filename": "m.safetensors"})
        self.assertEqual(status, 200)
        self.assertNotIn("records", shown)
        self.assertNotIn("hash", shown["local"])
        self.assertEqual((shown["chosen"], shown["versions"][0]["check"]["state"], shown["local"]["hash_known"]), ("2", "match", True))
        picture = shown["versions"][0]["images"][0]
        self.assertTrue(picture.startswith("/anomalous/link_fetch/picture?token="))
        with mock.patch.object(link_guard, "get_picture", return_value=(PNG, ".png")):
            query = dict(item.split("=") for item in picture.split("?")[1].split("&"))
            status, body = self.call(link_fetch.api_picture, query=query)
            self.assertEqual((status, body), (200, PNG))
            self.assertEqual(self.call(link_fetch.api_picture, query={**query, "index": "5"})[0], 404)
            self.assertEqual(self.call(link_fetch.api_picture, query={**query, "token": "nope"})[0], 404)
            status, result = self.call(link_fetch.api_apply, {"token": shown["token"], "version": "2", "choices": {"cover": 0}})
        self.assertEqual((status, result["status"], result["cover"]), (200, "success", "new"))
        status, result = self.call(link_fetch.api_apply, {"token": "gone", "version": "2"})
        self.assertEqual((status, result["error"]), (410, "expired"))

    def test_links_it_cannot_fetch(self):
        self.assertEqual(self.call(link_fetch.api_preview, {"url": "https://huggingface.co/a/b"}),
                         (200, {"status": "success", "site": "web", "page": "https://huggingface.co/a/b"}))
        self.assertEqual(self.call(link_fetch.api_preview, {"url": "not a link"})[1]["error"], "not_link")
        self.assertEqual(self.call(link_fetch.api_preview, {"url": "https://civitai.com/user/x"})[1]["error"], "not_model_page")
        for raised, code, status in ((link_guard.Missing(404), "missing", 404), (link_guard.Unreachable("timeout"), "unreachable", 502),
                                     (link_guard.Refused("private_address"), "refused", 400)):
            with mock.patch.dict(link_fetch.READERS, civitai=mock.Mock(side_effect=raised)):
                got_status, body = self.call(link_fetch.api_preview, {"url": "https://civitai.com/models/1"})
            self.assertEqual((got_status, body["error"]), (status, code))

    def test_a_mismatch_answers_409_until_confirmed(self):
        with mock.patch.dict(link_fetch.READERS, modelscope=lambda link: page(sha=SHA_OTHER)):
            _status, shown = self.call(link_fetch.api_preview, {"url": "https://modelscope.cn/models/o/n"})
        status, body = self.call(link_fetch.api_apply, {"token": shown["token"], "version": "2", "choices": {}})
        self.assertEqual((status, body["error"]), (409, "mismatch"))
        status, body = self.call(link_fetch.api_apply, {"token": shown["token"], "version": "2", "choices": {}, "confirmed": True})
        self.assertEqual((status, body["check"]["state"]), (200, "mismatch"))


if __name__ == "__main__":
    unittest.main()
