"""The gallery's listing of the output folder: every picture and video under it with its subfolder ("a/b"),
other files left out, newest first; a junction is entered and a folder symlink is not, as os.walk does."""
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

PLUGIN_DIR = Path(__file__).resolve().parents[1]
COMFY_ROOT = PLUGIN_DIR.parents[1]
sys.path.insert(0, str(COMFY_ROOT))
sys.path.insert(0, str(PLUGIN_DIR))

from api import gallery_routes  # noqa: E402


def _file(path, stamp):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"x")
    os.utime(path, (stamp, stamp))


def _walk_listing(output):
    """What the listing gave with os.walk: (subfolder, filename) of the gallery's files."""
    found = set()
    for root, _, files in os.walk(output):
        sub = os.path.relpath(root, output)
        for name in files:
            if os.path.splitext(name)[1].lower() in gallery_routes.GALLERY_IMAGE_EXTENSIONS | gallery_routes.GALLERY_VIDEO_EXTENSIONS:
                found.add(("" if sub == "." else sub.replace(os.sep, "/"), name))
    return found


class GalleryWalkTests(unittest.TestCase):
    def test_nested_pictures_with_their_subfolders_newest_first(self):
        now = time.time()
        with tempfile.TemporaryDirectory() as output:
            root = Path(output)
            _file(root / "top.png", now - 30)
            _file(root / "Run 1" / "a.webp", now - 20)
            _file(root / "Run 1" / "deep" / "b.mp4", now - 10)
            _file(root / "Run 1" / "notes.txt", now)
            _file(root / "empty" / "readme.md", now)
            listed = gallery_routes._collect_gallery_images(output)
        self.assertEqual([(item["subfolder"], item["filename"]) for item in listed],
                         [("Run 1/deep", "b.mp4"), ("Run 1", "a.webp"), ("", "top.png")])
        self.assertEqual([item["media_type"] for item in listed], ["video", "image", "image"])
        self.assertTrue(all(item["bytes"] == 1 and item["type"] == "output" for item in listed))

    def test_links_entered_as_os_walk_enters_them(self):
        now = time.time()
        with tempfile.TemporaryDirectory() as temporary:
            output, elsewhere = Path(temporary) / "output", Path(temporary) / "elsewhere"
            _file(output / "mine.png", now)
            _file(elsewhere / "linked.png", now)
            made = []
            if os.name == "nt" and subprocess.run(["cmd", "/c", "mklink", "/J", str(output / "junction"), str(elsewhere)],
                                                  capture_output=True).returncode == 0:
                made.append("junction")
            try:
                os.symlink(elsewhere, output / "symlink", target_is_directory=True)
                made.append("symlink")
            except (OSError, NotImplementedError):
                pass
            if not made:
                self.skipTest("this computer makes no folder links")
            listed = {(item["subfolder"], item["filename"]) for item in gallery_routes._collect_gallery_images(str(output))}
            self.assertEqual(listed, _walk_listing(str(output)))
            self.assertIn(("", "mine.png"), listed)


if __name__ == "__main__":
    unittest.main()
