"""Reading output provenance must keep the image's recorded hash separate from catalog metadata."""
from pathlib import Path
import hashlib
import json
import sys
import tempfile
import unittest
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]
from api import output_models as models


class OutputModelTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.model = root / "one.safetensors"
        self.model.write_bytes(b"model fixture")
        self.data = {"rel": self.model.name, "type": "checkpoints", "path_idx": 0}
        patcher = mock.patch.object(models.folder_paths, "get_folder_paths", return_value=[str(root)])
        patcher.start()
        self.addCleanup(patcher.stop)

    async def post(self, action, data):
        request = mock.Mock(path="/anomalous/output_models/" + action)
        request.json = mock.AsyncMock(return_value=data)
        return await (models.api_candidates if action == "candidates" else models.api_model)(request)

    async def test_hash_requires_exact_bytes_and_one_worker(self):
        expected = hashlib.sha256(self.model.read_bytes()).hexdigest()
        for sha, matched in [(expected.upper(), True), ("f" * 64, False)]:
            response = await self.post("verify", dict(self.data, sha256=sha))
            self.assertEqual(response.status, 200)
            result = json.loads(response.body)
            self.assertEqual(result["verified"], matched)
            self.assertEqual("model" in result, matched)
        with models._hash_gate:
            self.assertEqual((await self.post("verify", dict(self.data, sha256=expected))).status, 429)
        with mock.patch.object(models.hashlib, "file_digest", side_effect=AssertionError):
            response = await self.post("open", self.data)
            self.assertFalse(json.loads(response.body)["verified"])

    async def test_changed_file_is_reported_during_verification(self):
        digest = hashlib.file_digest
        def change_after_read(stream, algorithm):
            value = digest(stream, algorithm)
            with self.model.open("ab") as out:
                out.write(b"changed")
            return value
        with mock.patch.object(models.hashlib, "file_digest", side_effect=change_after_read):
            response = await self.post("verify", dict(self.data, sha256="0" * 64))
        self.assertEqual(response.status, 409)
        self.assertNotIn("model", json.loads(response.body))

    async def test_invalid_and_removed_selections(self):
        for rel in ["../one.safetensors", "C:/invalid.safetensors", "sub/file:stream.gguf", "/one.gguf", "one.json"]:
            self.assertEqual((await self.post("open", dict(self.data, rel=rel))).status, 400, rel)
        self.assertEqual((await self.post("verify", dict(self.data, sha256="abc"))).status, 400)
        self.assertEqual((await self.post("open", dict(self.data, rel="absent.sft"))).status, 404)
        self.assertEqual((await self.post("candidates", {"refs":[{"name":"x", "category":"other", "size":True}]})).status, 400)

    async def test_candidate_details_never_inspect_a_model_header(self):
        row = {"root": 0, "rel": self.model.name, "bytes": self.model.stat().st_size}
        with mock.patch.object(models.folder_paths, "folder_names_and_paths", {"checkpoints": True}), \
                mock.patch.object(models, "invoke", return_value=[{"total": 1, "candidates": [row]}]), \
                mock.patch("api.metadata.inspect_file", side_effect=AssertionError):
            response = await self.post("candidates", {"refs":[{"name":self.model.name, "category":"checkpoint"}]})
        self.assertEqual(response.status, 200)
        self.assertEqual(json.loads(response.body)["matches"][0]["candidates"][0]["type"], "checkpoints")
