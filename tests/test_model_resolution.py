"""Model Check's lookup by hash: copies of one file, and same-size files that are other files."""
import asyncio
import hashlib
import json
import os
from pathlib import Path
import tempfile
from unittest import mock
import sys
import unittest

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]
from api import media_routes, metadata, model_resolution, models, resolution_index, sandbox

A = 'A' * 64
B = 'B' * 64


def candidate(filename, size, *hashes):
    return {'type': 'checkpoints', 'filename': filename, 'path': f'/nowhere/{filename}', 'size': size, 'hashes': set(hashes)}


class ResolveByHashTests(unittest.TestCase):
    def test_copies_of_one_file_are_that_file(self):
        copies = [candidate('b/copy.safetensors', 10, A), candidate('a/other-name.safetensors', 10, A)]
        result = models._resolve_from_candidates(copies, A, 10, 'models/copy.safetensors')
        self.assertTrue(result['found'])
        self.assertEqual(result['filename'], 'b/copy.safetensors')  # the copy of the same name
        self.assertEqual(result['copies'], 2)
        # no copy of that name: the first by path, still the same file
        result = models._resolve_from_candidates(copies, A, 10, 'elsewhere.safetensors')
        self.assertEqual(result['filename'], 'a/other-name.safetensors')
        # without a size too
        result = models._resolve_from_candidates(copies, A, None, 'copy.safetensors')
        self.assertEqual((result['found'], result['filename']), (True, 'b/copy.safetensors'))

    def test_a_name_never_makes_another_file_count(self):
        result = models._resolve_from_candidates([candidate('copy.safetensors', 10, B)], A, 10, 'copy.safetensors')
        self.assertFalse(result['found'])
        self.assertNotIn('confirmation_required', result)

    def test_same_size_with_another_hash_is_not_here(self):
        result = models._resolve_from_candidates([candidate('x.safetensors', 10, B)], A, 10)
        self.assertEqual(result, {'found': False})

    def test_the_hash_at_another_size_is_a_conflict(self):
        result = models._resolve_from_candidates([candidate('x.safetensors', 11, A)], A, 10)
        self.assertTrue(result.get('identity_conflict'))

    def test_size_alone_is_only_a_candidate(self):
        result = models._resolve_from_candidates([candidate('x.safetensors', 10)], '', 10)
        self.assertFalse(result['found'])
        self.assertTrue(result['confirmation_required'])
        two = [candidate('x.safetensors', 10), candidate('y.safetensors', 10)]
        self.assertTrue(models._resolve_from_candidates(two, '', 10)['ambiguous'])


class IndexTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.model = self.root / 'a.gguf'
        self.model.write_bytes(b'model')
        self.info = self.model.with_suffix('.info')
        self.sidecar(self.info, A)
        paths = mock.patch.object(model_resolution.folder_paths, 'get_folder_paths', return_value=[str(self.root)])
        paths.start()
        self.addCleanup(paths.stop)
        metadata.clear_metadata_cache()
        self.addCleanup(metadata.clear_metadata_cache)

    @staticmethod
    def sidecar(path, digest):
        path.write_text(json.dumps({'files': [{'hashes': {'SHA256': digest}}]}), encoding='utf8')

    def resolve(self, digest, size=None):
        rows = models._collect_resolution_candidates(['checkpoints'])
        return models._resolve_from_candidates(rows, digest, size)

    def test_hot_lookup_reuses_listing_and_scalar_evidence(self):
        with mock.patch.object(resolution_index.time, 'monotonic', return_value=100), \
                mock.patch.object(metadata, 'get_metadata', side_effect=AssertionError), \
                mock.patch.object(metadata.copy, 'deepcopy', side_effect=AssertionError), \
                mock.patch.object(metadata, 'inspect_file', side_effect=AssertionError):
            (self.root / 'no-sidecar.safetensors').touch()
            self.assertTrue(self.resolve(A)['found'])
            with mock.patch.object(os, 'scandir', side_effect=AssertionError), \
                    mock.patch.object(resolution_index.json, 'load', side_effect=AssertionError):
                self.assertTrue(self.resolve(A, 42)['identity_conflict'])
                self.assertEqual(self.resolve(B), {'found': False})
            asyncio.run(media_routes.api_clear_cache(None))
            self.assertEqual(len(resolution_index._directories), 0)
            self.assertEqual(resolution_index._read_hash.cache_info().currsize, 0)

    def test_expired_membership_replaces_the_previous_directory_snapshot(self):
        with mock.patch.object(resolution_index.time, 'monotonic', side_effect=[100, 101, 106]), \
                mock.patch.object(resolution_index, '_scan', wraps=resolution_index._scan) as scan:
            for _ in range(3):
                self.assertTrue(self.resolve(A)['found'])
        self.assertEqual(scan.call_count, 2)
        self.assertEqual(len(resolution_index._directories), 1)

    def test_content_membership_and_layout_changes_are_immediate(self):
        self.assertTrue(self.resolve(A)['found'])
        old = self.info.stat().st_mtime_ns
        self.sidecar(self.info, B)
        os.utime(self.info, ns=(old, old + 1000000000))
        self.assertFalse(self.resolve(A)['found'])
        self.assertTrue(self.resolve(B)['found'])
        self.info.unlink()
        self.assertFalse(self.resolve(B)['found'])
        hidden = self.root / '.amb'
        hidden.mkdir()
        self.sidecar(hidden / self.info.name, B)
        self.assertTrue(self.resolve(B)['found'])
        nested = self.root / 'nested'
        nested.mkdir()
        path = nested / 'new.gguf'
        path.write_bytes(b'new')
        self.sidecar(path.with_suffix('.civitai.info'), A)
        self.assertEqual(self.resolve(A)['filename'], 'nested/new.gguf')
        path.unlink()
        self.assertFalse(self.resolve(A)['found'])
        self.model.write_bytes(b'changed size')
        self.assertTrue(self.resolve(B, 5)['identity_conflict'])

    def test_model_replaced_during_hash_cannot_be_certified(self):
        self.info.unlink()
        def replace_while_reading(path):
            self.model.write_bytes(b'new download')
            return A
        with mock.patch.object(model_resolution, 'file_sha256', side_effect=replace_while_reading):
            self.assertFalse(self.resolve(A, 5)['found'])
        self.assertFalse(self.info.exists())

    def test_exact_size_computes_only_on_demand_and_respects_sandbox(self):
        self.info.unlink()
        digest = hashlib.sha256(self.model.read_bytes()).hexdigest()
        with mock.patch.object(sandbox, 'is_on', return_value=True):
            self.assertFalse(self.resolve(digest)['found'])
            self.assertTrue(self.resolve(digest, 5)['found'])
            self.assertFalse(self.info.exists())
        self.assertTrue(self.resolve(digest, 5)['found'])
        self.assertTrue(self.resolve(digest)['found'])
        self.model.write_bytes(b'other-version')
        self.assertFalse(self.resolve(digest)['found'])

if __name__ == '__main__':
    unittest.main()
