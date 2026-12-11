"""Offline tests for tools/live_site_check.py (sample picking, dummy-key CDN guard, exit codes)."""
import importlib.util
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

PLUGIN = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("amb_live_site_check", PLUGIN / "tools" / "live_site_check.py")
live = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(live)

SHA = "A" * 64
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 32


def _listing():
    return {
        "items": [
            {"id": 1, "nsfw": True, "name": "Skipped NSFW", "modelVersions": []},
            {
                "id": 42,
                "nsfw": False,
                "name": "Sample Model",
                "modelVersions": [
                    {
                        "id": 99,
                        "files": [{"type": "Model", "hashes": {"SHA256": SHA.lower()}}],
                        "images": [{"type": "image", "url": "https://image.civitai.com/x/u/width=450/pic.png"}],
                    }
                ],
            },
        ]
    }


def _fake_mods(*, media_fail=None, ms_fail=None):
    seen = {"keys": [], "media_urls": []}

    class _CivitaiClient:
        CIVITAI_API_KEY = None

        @staticmethod
        def api_hosts():
            return ["civitai.com", "civitai.red"]

        @staticmethod
        def answered(_host):
            pass

        @staticmethod
        def fetch_civitai_info(sha, max_retries=2):
            assert sha == SHA
            return {
                "id": 99,
                "modelId": 42,
                "images": [{"type": "image", "url": "https://image.civitai.com/x/u/width=450/pic.png"}],
            }

        @staticmethod
        def fetch_model_description(model_id):
            assert model_id == 42
            return "<p>ok</p>"

        @staticmethod
        def download_media(url, base_path, max_retries=2):
            seen["keys"].append(_CivitaiClient.CIVITAI_API_KEY)
            seen["media_urls"].append(url)
            if media_fail:
                raise media_fail
            out = base_path + ".png"
            Path(out).write_bytes(PNG)
            return out

    class _LinkGuard:
        @staticmethod
        def get_json(_url):
            return _listing()

        @staticmethod
        def picture_type(data):
            return ".png" if data.startswith(b"\x89PNG") else ""

        @staticmethod
        def get_picture(_url):
            return PNG, ".png"

    class _LinkCivitai:
        @staticmethod
        def fetch(_link):
            return {
                "site": "civitai",
                "name": "Sample Model",
                "records": {"99": {}},
                "versions": [{"key": "99", "images": ["https://image.civitai.com/x/u/width=450/pic.png"]}],
            }

    class _LinkModelscope:
        @staticmethod
        def fetch(_link):
            if ms_fail:
                raise ms_fail
            return {
                "site": "modelscope",
                "name": "Wan2.2",
                "versions": [{"key": "1", "images": ["https://resources.modelscope.cn/a.png"]}],
            }

    class _LinkSources:
        @staticmethod
        def parse_link(url):
            if "modelscope" in url:
                return {"site": "modelscope", "domain": "modelscope.cn", "owner": "muse", "name": "Wan"}
            return {"site": "civitai", "model_id": 42, "version_id": 99}

    mods = {
        "civitai_client": _CivitaiClient,
        "link_guard": _LinkGuard,
        "link_civitai": _LinkCivitai,
        "link_modelscope": _LinkModelscope,
        "link_sources": _LinkSources,
    }
    return mods, seen


class LiveSiteCheckTests(unittest.TestCase):
    def test_pick_civitai_sample_and_original_url(self):
        sample = live.pick_civitai_sample(_listing())
        self.assertEqual(sample["model_id"], 42)
        self.assertEqual(sample["version_id"], 99)
        self.assertEqual(sample["sha256"], SHA)
        self.assertEqual(
            live.to_original_civitai_url(sample["image_url"]),
            "https://image.civitai.com/x/u/original=true/pic.png",
        )

    def test_media_check_forces_non_empty_key_and_restores_it(self):
        mods, seen = _fake_mods()
        code, results = live.run_checks(mods)
        self.assertEqual(code, 0)
        self.assertEqual([r["status"] for r in results], ["PASS"] * 5)
        self.assertEqual(seen["keys"], ["amb-canary-dummy-key"])
        self.assertEqual(seen["media_urls"], ["https://image.civitai.com/x/u/original=true/pic.png"])
        self.assertIsNone(mods["civitai_client"].CIVITAI_API_KEY)

    def test_media_401_fails_and_still_restores_key(self):
        mods, _ = _fake_mods(media_fail=RuntimeError("http:401"))
        code, results = live.run_checks(mods)
        self.assertEqual(code, 1)
        self.assertIsNone(mods["civitai_client"].CIVITAI_API_KEY)
        media_res = next(r for r in results if r["name"] == "civitai_media_cdn")
        self.assertEqual(media_res["status"], "FAIL")
        self.assertIn("Authorization", media_res["detail"])

    def test_soft_modelscope_warns_without_failing(self):
        mods, _ = _fake_mods(ms_fail=RuntimeError("http:403"))
        code_soft, res_soft = live.run_checks(mods, soft_modelscope=True)
        self.assertEqual(code_soft, 0)
        self.assertEqual(res_soft[-1]["status"], "WARN")

        code_strict, res_strict = live.run_checks(mods, soft_modelscope=False)
        self.assertEqual(code_strict, 1)
        self.assertEqual(res_strict[-1]["status"], "FAIL")

    def test_markdown_summary_formats_cleanly(self):
        mods, _ = _fake_mods(ms_fail=RuntimeError("timeout"))
        _, results = live.run_checks(mods, soft_modelscope=True)
        md = live.render_markdown(results)
        self.assertIn("## AMB Live Site Check", md)
        self.assertIn("`civitai_media_cdn`", md)
        self.assertIn("**WARN**", md)
        self.assertNotIn("amb-canary-dummy-key", md)


if __name__ == "__main__":
    unittest.main()
