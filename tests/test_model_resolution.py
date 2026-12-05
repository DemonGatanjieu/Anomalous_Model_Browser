"""Model Check's lookup by hash: copies of one file, and same-size files that are other files."""
from pathlib import Path
import sys
import unittest

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]
from api import models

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


if __name__ == '__main__':
    unittest.main()
