import asyncio
import importlib.util
import os
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from aiohttp import web
from aiohttp.test_utils import make_mocked_request

REPO_ROOT = Path(__file__).resolve().parent.parent
STYLE_BUNDLE_PATH = REPO_ROOT / "api" / "style_bundle.py"


def _load_style_bundle():
    spec = importlib.util.spec_from_file_location("amb_style_bundle_test", STYLE_BUNDLE_PATH)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


sb = _load_style_bundle()


class StyleBundleTests(unittest.TestCase):
    def test_real_manifest_order_zero_imports_and_rewritten_urls(self):
        manifest_path = REPO_ROOT / "web" / "styles.css"
        manifest_text = manifest_path.read_text(encoding="utf-8")
        expected_names = re.findall(r'\./styles/([^"?\s\')]+)', manifest_text)
        self.assertGreaterEqual(len(expected_names), 80)

        cache = sb.StyleBundleCache()
        body, etag, count = cache.get_bundle()
        css = body.decode("utf-8")

        self.assertEqual(count, len(expected_names))
        self.assertTrue(etag.startswith('"sha256-') and etag.endswith('"'))
        self.assertNotIn("@import", css)

        # Verify manifest order matches order in bundled output via a unique snippet per file.
        cursor = 0
        for name in expected_names:
            text = (REPO_ROOT / "web" / "styles" / name).read_text(encoding="utf-8-sig").replace("\r\n", "\n")
            marker = next((line.strip() for line in text.splitlines() if len(line.strip()) >= 12), "")
            if marker and "url(" not in marker:
                pos = css.find(marker, cursor)
                self.assertGreaterEqual(pos, cursor, f"Order mismatch for {name}: {marker!r}")
                cursor = pos

        # Relative asset URLs rewritten to /extensions/<plugin>/assets/... and data URIs preserved.
        prefix = sb.EXTENSION_STATIC_PREFIX
        self.assertIn(f"url('{prefix}assets/abyssal_scarlet_mansion.webp')", css)
        self.assertIn(f"url('{prefix}assets/archive_library_bg.webp')", css)
        self.assertIn(f"url('{prefix}assets/abyssal_currents_bg.webp')", css)
        self.assertIn(f"url('{prefix}assets/abyssal_bg_concept.webp')", css)
        self.assertIn('url("data:image/svg+xml,', css)
        self.assertNotIn("url('../assets/", css)
        self.assertNotIn("url('assets/", css)

    def test_traversal_and_external_imports_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            web_dir = Path(tmp) / "web"
            styles_dir = web_dir / "styles"
            styles_dir.mkdir(parents=True)
            (styles_dir / "ok.css").write_text(".amb-a { color: red; }\n", encoding="utf-8")
            (web_dir / "outside.css").write_text(".amb-b { color: blue; }\n", encoding="utf-8")
            (Path(tmp) / "secret.css").write_text(".amb-c { color: green; }\n", encoding="utf-8")

            bad_manifests = [
                '@import url("../outside.css");\n',
                '@import url("./styles/../../secret.css");\n',
                '@import url("/etc/passwd.css");\n',
                '@import url("https://example.com/a.css");\n',
                '@import url("./styles/../styles/ok.css");\n',
                '@import url("./styles/ok.txt");\n',
                '@import url("./styles/ok.css");\nbody { color: red; }\n',
            ]
            for text in bad_manifests:
                with self.subTest(manifest=text.strip()):
                    with self.assertRaises(ValueError):
                        sb.parse_manifest(text, str(web_dir))

    def test_etag_cache_hit_and_auto_rebuild_on_change(self):
        with tempfile.TemporaryDirectory() as tmp:
            web_dir = Path(tmp) / "web"
            styles_dir = web_dir / "styles"
            assets_dir = web_dir / "assets"
            styles_dir.mkdir(parents=True)
            assets_dir.mkdir(parents=True)
            (assets_dir / "bg.webp").write_bytes(b"RIFF")

            first = styles_dir / "01-a.css"
            second = styles_dir / "02-b.css"
            manifest = web_dir / "styles.css"
            first.write_text(".amb-a { background: url('../assets/bg.webp'); }\n", encoding="utf-8")
            second.write_text(".amb-b { color: #fff; }\n", encoding="utf-8")
            manifest.write_text(
                '@import url("./styles/01-a.css?v=1");\n@import url("./styles/02-b.css?v=1");\n',
                encoding="utf-8",
            )

            cache = sb.StyleBundleCache(web_dir=str(web_dir), extension_prefix="/extensions/TestAMB/")
            body1, etag1, count1 = cache.get_bundle()
            self.assertEqual(count1, 2)
            self.assertIn(b"url('/extensions/TestAMB/assets/bg.webp')", body1)

            # Second read with unchanged files returns the exact same cached bytes & ETag.
            body2, etag2, count2 = cache.get_bundle()
            self.assertIs(body1, body2)
            self.assertEqual(etag1, etag2)
            self.assertEqual(count2, 2)

            # Editing an imported stylesheet invalidates immediately (advance mtime_ns as well as size).
            second.write_text(".amb-b { color: #000; opacity: 0.9; }\n", encoding="utf-8")
            st = second.stat()
            os.utime(second, ns=(st.st_atime_ns, st.st_mtime_ns + 1_000_000))
            body3, etag3, count3 = cache.get_bundle()
            self.assertEqual(count3, 2)
            self.assertNotEqual(etag1, etag3)
            self.assertIn(b"opacity: 0.9;", body3)

            # Updating the manifest order also rebuilds immediately.
            manifest.write_text(
                '@import url("./styles/02-b.css?v=2");\n@import url("./styles/01-a.css?v=2");\n',
                encoding="utf-8",
            )
            mst = manifest.stat()
            os.utime(manifest, ns=(mst.st_atime_ns, mst.st_mtime_ns + 1_000_000))
            body4, etag4, count4 = cache.get_bundle()
            self.assertEqual(count4, 2)
            self.assertNotEqual(etag3, etag4)
            self.assertLess(body4.index(b".amb-b"), body4.index(b".amb-a"))

    def test_http_handler_200_and_304(self):
        with tempfile.TemporaryDirectory() as tmp:
            web_dir = Path(tmp) / "web"
            styles_dir = web_dir / "styles"
            styles_dir.mkdir(parents=True)
            (styles_dir / "01-a.css").write_text(".amb-a { color: red; }\n", encoding="utf-8")
            (web_dir / "styles.css").write_text('@import url("./styles/01-a.css");\n', encoding="utf-8")
            temp_cache = sb.StyleBundleCache(web_dir=str(web_dir), extension_prefix="/extensions/TestAMB/")

            async def run():
                with mock.patch.object(sb, "_default_cache", temp_cache):
                    req1 = make_mocked_request("GET", "/anomalous/styles.css")
                    resp1 = await sb.api_styles_css(req1)
                    self.assertEqual(resp1.status, 200)
                    self.assertEqual(resp1.content_type, "text/css")
                    self.assertEqual(resp1.charset, "utf-8")
                    self.assertEqual(resp1.headers.get("Cache-Control"), "no-cache")
                    etag = resp1.headers.get("ETag")
                    self.assertTrue(etag and etag.startswith('"sha256-'))
                    self.assertIn(b".amb-a", resp1.body)

                    # Exact ETag hit -> 304 Not Modified
                    req2 = make_mocked_request("GET", "/anomalous/styles.css", headers={"If-None-Match": etag})
                    resp2 = await sb.api_styles_css(req2)
                    self.assertEqual(resp2.status, 304)
                    self.assertEqual(resp2.headers.get("ETag"), etag)
                    self.assertEqual(resp2.headers.get("Cache-Control"), "no-cache")

                    # Weak / comma-list ETag hit -> 304 Not Modified
                    req3 = make_mocked_request(
                        "GET",
                        "/anomalous/styles.css",
                        headers={"If-None-Match": f'"other", W/{etag}'},
                    )
                    resp3 = await sb.api_styles_css(req3)
                    self.assertEqual(resp3.status, 304)

                    # Mismatched ETag -> 200 OK
                    req4 = make_mocked_request("GET", "/anomalous/styles.css", headers={"If-None-Match": '"stale"'})
                    resp4 = await sb.api_styles_css(req4)
                    self.assertEqual(resp4.status, 200)

                    # Route registration check
                    app = web.Application()
                    sb.register_routes(app)
                    paths = [r.resource.canonical for r in app.router.routes() if r.method == "GET"]
                    self.assertIn("/anomalous/styles.css", paths)

            asyncio.run(run())

    def test_url_rewrite_skips_comments_and_external_urls(self):
        with tempfile.TemporaryDirectory() as tmp:
            web_dir = Path(tmp) / "web"
            (web_dir / "assets").mkdir(parents=True)
            (web_dir / "assets" / "a.webp").write_bytes(b"x")
            css = (
                "/* url('../assets/ignored.webp') */\n"
                ".amb-x { background: url('../assets/a.webp?v=2#h'), url('assets/a.webp'), "
                'url("data:image/svg+xml,<svg/>"), url(https://cdn.example/x.png), url(/root/y.png), '
                "url('../../../escape.png'); }\n"
            )
            out = sb.rewrite_css_urls(css, "styles", os.path.realpath(web_dir), "/extensions/AMB/")
            self.assertIn("/* url('../assets/ignored.webp') */", out)
            self.assertIn("url('/extensions/AMB/assets/a.webp?v=2#h')", out)
            self.assertIn("url('/extensions/AMB/assets/a.webp')", out)
            self.assertIn('url("data:image/svg+xml,<svg/>")', out)
            self.assertIn("url(https://cdn.example/x.png)", out)
            self.assertIn("url(/root/y.png)", out)
            self.assertIn("url('../../../escape.png')", out)


if __name__ == "__main__":
    unittest.main()
