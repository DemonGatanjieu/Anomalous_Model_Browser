"""Verify fixed release downloads without networking or executing fixtures."""
import hashlib
import io
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch
from urllib.request import Request

from aiohttp.test_utils import make_mocked_request

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]
from api import engine_download as download, evolution_engine as engine


class Asset(io.BytesIO):
    def __init__(self, body, url):
        super().__init__(body)
        self.url = url

    def geturl(self):
        return self.url


class DownloadTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        for obj, name, value in (
            (engine, "ENGINE", self.root / "local.exe"),
            (engine.folder_paths, "get_user_directory", lambda: str(self.root / "user")),
            (engine, "platform_key", lambda: "windows-x86_64"),
        ):
            token = patch.object(obj, name, value)
            token.start()
            self.addCleanup(token.stop)
        engine._probe.cache_clear()
        self.addCleanup(engine._probe.cache_clear)
        self.destination = engine.cached_engine()
        self.binary = b"official Windows mock"
        self.name = f"amb-engine-windows-x86_64-p{engine.EXPECTED_PROTOCOL_VERSION}.exe"
        self.digest = hashlib.sha256(self.binary).hexdigest()
        self.manifest = f"{self.digest}  {self.name}\n".encode()

    def mock_proxy(self, url, *, timeout, redirect):
        self.assertEqual(timeout, 20)
        self.assertIsInstance(redirect, download.ReleaseRedirect)
        root = f"{download._RELEASE}/{download.ENGINE_RELEASE}/"
        self.assertIn(url, (root + "SHA256SUMS.txt", root + self.name))
        return Asset(self.manifest if url.endswith(".txt") else self.binary, url)

    def mock_worker(self, path, payload, timeout):
        self.assertEqual(payload, {"op": "health"})
        return {"protocol_version": engine.EXPECTED_PROTOCOL_VERSION if path.read_bytes() == self.binary else 1}

    def test_atomic_install_uses_proxy_and_selection_prefers_compatible_local(self):
        engine.ENGINE.write_bytes(b"old local")
        with patch.object(download, "urlopen", side_effect=self.mock_proxy) as proxy, \
                patch.object(engine, "_invoke", side_effect=self.mock_worker):
            result = download._download()
            self.assertEqual((result["status"], result["sha256"]), ("installed", self.digest))
            self.assertEqual(engine._selection()[0], self.destination)
            self.assertEqual((result["source"], result["platform"]), ("downloaded", "windows-x86_64"))
            self.assertEqual(self.destination.read_bytes(), self.binary)
            self.assertEqual(list(self.destination.parent.iterdir()), [self.destination])
            self.assertEqual(download._download()["status"], "already_installed")
            self.assertEqual(proxy.call_count, 2)
            engine.ENGINE.write_bytes(self.binary)
            self.assertEqual(engine._selection()[0], engine.ENGINE)
            self.assertEqual(engine._health()["source"], "local")  # Settings says which one is used

    async def test_health_reports_modes_of_selected_binary(self):
        self.destination.parent.mkdir(parents=True)
        self.destination.touch()
        def health(path, payload, timeout):
            result = {"protocol_version": engine.EXPECTED_PROTOCOL_VERSION}
            if path == self.destination:
                result["modes"] = ["serve"]
            return result
        with patch.object(engine, "_invoke", side_effect=health):
            for source, modes in (("downloaded", ["serve"]), ("local", [])):
                if source == "local":
                    engine.ENGINE.touch()
                response = await engine.api_health(None)
                body = json.loads(response.body)
                self.assertEqual((body["source"], body["modes"]), (source, modes))

    def test_mismatch_and_protocol_failure_leave_previous_file_and_no_parts(self):
        self.destination.parent.mkdir(parents=True)
        self.destination.write_bytes(b"legacy")
        with patch.object(download, "urlopen", side_effect=self.mock_proxy), \
                patch.object(engine, "_invoke", return_value={"protocol_version": 1}) as worker:
            digest_manifest = self.manifest
            self.manifest = b"0" * 64 + f"  {self.name}\n".encode()
            with self.assertRaisesRegex(download.DownloadError, "sha256_mismatch"):
                download._download()
            self.assertEqual(worker.call_count, 1)  # Existing file probe only.
            self.manifest = digest_manifest
            with self.assertRaisesRegex(download.DownloadError, "incompatible_engine"):
                download._download()
        self.assertEqual(self.destination.read_bytes(), b"legacy")
        self.assertEqual(list(self.destination.parent.iterdir()), [self.destination])

    def test_checksum_and_redirect_allowlists_reject_ambiguous_or_untrusted_inputs(self):
        for manifest in (b"", self.manifest * 2, b"unparseable\n", b"x" * (download._MAX_MANIFEST + 1)):
            with self.subTest(manifest=manifest[:16]), self.assertRaisesRegex(download.DownloadError, "invalid_checksums"):
                download._expected_hash(manifest, self.name)
        request = Request(download._RELEASE)
        handler = download.ReleaseRedirect()
        for url in ("http://github.com/asset", "https://example.org/asset", "https://github.com:400/asset",
                    "https://github.com@127.0.0.1/asset"):
            with self.subTest(url=url), self.assertRaisesRegex(download.DownloadError, "untrusted_redirect"):
                handler.redirect_request(request, None, 302, "moved", {}, url)
        asset = "https://release-assets.githubusercontent.com/asset?signature=example"
        self.assertEqual(handler.redirect_request(request, None, 302, "moved", {}, asset).full_url, asset)

    async def test_download_needs_explicit_local_same_origin_confirmation(self):
        async def request(remote, body, origin=None):
            mocked = make_mocked_request("POST", "/anomalous/evolution/download",
                                         headers={"Host": "localhost:8188", **({"Origin": origin} if origin else {})})
            with patch.object(type(mocked), "remote", remote), patch.object(
                    type(mocked), "content_type", "application/json"), patch.object(mocked, "json", AsyncMock(return_value=body)):
                return await download.api_download(mocked)

        with patch.object(download, "_download", return_value={"status": "installed"}) as install:
            for remote, body, origin, status in [
                ("192.168.0.9", {"confirm": True}, None, 403),
                ("127.0.0.1", {"confirm": True}, "https://elsewhere.test", 403),
                ("127.0.0.1", {"confirm": 1}, None, 400),
                ("127.0.0.1", {"confirm": True}, "http://localhost:8188", 200),
            ]:
                result = await request(remote, body, origin)
                self.assertEqual(result.status, status, json.loads(result.body))
            install.assert_called_once_with()
