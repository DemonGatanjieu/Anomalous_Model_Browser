"""Bounded creation, including Windows junctions and spurious name collisions."""
import errno
import os
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest
from unittest import mock

import file_creation
from test_model_paths_linked import link_folder


class FileCreationTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def test_missing_name_reported_as_taken_stops_immediately(self):
        for operation, create in (("open", file_creation.mkstemp), ("mkdir", file_creation.mkdtemp)):
            with self.subTest(operation=operation), mock.patch.object(
                os, operation, side_effect=FileExistsError
            ) as attempt:
                with self.assertRaises(OSError) as failure:
                    create(dir=self.root)
                self.assertEqual(failure.exception.errno, errno.EIO)
                attempt.assert_called_once()
                if operation == "open":
                    self.assertTrue(attempt.call_args.args[1] & os.O_EXCL)

    def test_repeated_real_collisions_are_bounded(self):
        existing = self.root / "tmpfixed"
        existing.write_bytes(b"keep")
        for operation, create in (("open", file_creation.mkstemp), ("mkdir", file_creation.mkdtemp)):
            with self.subTest(operation=operation), mock.patch.object(
                file_creation.uuid, "uuid4", return_value=SimpleNamespace(hex="fixed")
            ), mock.patch.object(os, operation, side_effect=FileExistsError) as attempt:
                with self.assertRaises(FileExistsError):
                    create(dir=self.root)
                self.assertGreater(attempt.call_count, 0)
                self.assertLessEqual(attempt.call_count, 8)
        self.assertEqual(existing.read_bytes(), b"keep")

    def test_real_collision_retries_without_overwriting(self):
        existing = self.root / "tmpfirst"
        existing.write_bytes(b"keep")
        names = [SimpleNamespace(hex=name) for name in ("first", "second")]
        with mock.patch.object(file_creation.uuid, "uuid4", side_effect=names):
            fd, path = file_creation.mkstemp(dir=self.root)
            with os.fdopen(fd, "wb") as stream:
                stream.write(b"new")
        self.assertEqual(Path(path).read_bytes(), b"new")
        self.assertEqual(existing.read_bytes(), b"keep")

    def test_exact_name_does_not_invite_retries_for_a_phantom_collision(self):
        with mock.patch("builtins.open", side_effect=FileExistsError) as attempt:
            with self.assertRaises(OSError) as failure:
                file_creation.open_new(self.root / "missing")
            self.assertEqual(failure.exception.errno, errno.EIO)
            attempt.assert_called_once()

    def test_linked_parent_keeps_exclusive_creation_and_cleans_up(self):
        disk, link = self.root / "disk", self.root / "other"
        disk.mkdir()
        if not link_folder(link, disk):
            self.skipTest("directory links not available")
        via = link / "styles" / ".amb"
        file_creation.ensure_directory(via)
        actual = disk / "styles" / ".amb"
        with file_creation.open_new(via / "marker", encoding="utf-8") as out:
            out.write("claimed")
        with self.assertRaises(FileExistsError):
            file_creation.open_new(via / "marker")
        self.assertEqual((actual / "marker").read_text(), "claimed")
        with self.assertRaisesRegex(ValueError, "abort"):
            with file_creation.temporary_directory(dir=via, prefix=".save-") as folder:
                self.assertTrue(os.path.samefile(Path(folder).parent, actual))
                fd, path = file_creation.mkstemp(dir=folder, suffix=".part")
                os.close(fd)
                self.assertTrue(Path(path).is_file())
                raise ValueError("abort")
        self.assertEqual(list(actual.iterdir()), [actual / "marker"])
