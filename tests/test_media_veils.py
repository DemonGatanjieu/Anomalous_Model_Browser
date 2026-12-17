"""Hiding and blurring single pictures, models and tags: the store, the Gallery, rating lookups and the
AI tools. No developer output directory or network."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import folder_paths

from api import backup, gallery_index as index, gallery_routes, media_ratings, media_veils, sandbox


class VeilTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.out = self.root / "output"
        (self.out / "set").mkdir(parents=True)
        for context in (patch.object(sandbox, "real_user_directory", return_value=str(self.root)),
                        patch.object(folder_paths, "get_output_directory", return_value=str(self.out))):
            context.start()
            self.addCleanup(context.stop)
        media_veils._cache["stamp"] = None
        index._pending.clear()
        for name in ("a.png", "b.png", "set/c.png"):
            (self.out / name).write_bytes(b"\x89PNG\r\n\x1a\n not a real picture")

    def search(self, **args):
        result = index.search(str(self.out), args)
        while result["progress"]:
            args["cursor"] = result["cursor"]
            result = index.search(str(self.out), args)
        return result

    def names(self, **args):
        return {(image["subfolder"] + "/" if image["subfolder"] else "") + image["filename"]: image.get("veil")
                for image in self.search(**args)["images"]}

    def test_store_validates_and_patches(self):
        self.assertEqual(media_veils.state(), media_veils.EMPTY)
        result = media_veils.change({"items": {"output:a.png": "hide"}, "tags": {" Private  Set ": "blur"}})
        self.assertEqual(result, {"items": {"output:a.png": "hide"}, "tags": {"private set": "blur"}})
        self.assertEqual(json.loads((self.root / "anomalous" / "content-rules" / "veils.json").read_text("utf-8")), result)
        media_veils.change({"items": {"output:a.png": None}})
        self.assertEqual(media_veils.state()["items"], {})
        for bad in ({"items": {"output:a.png": "show"}}, {"items": {"../x": "hide"}}, {"items": {"output:../a.png": "hide"}},
                    {"tags": {"": "hide"}}, {"other": {}}, {"items": {"loras": "hide"}}):
            with self.assertRaises(ValueError):
                media_veils.change(bad)
        self.assertEqual(media_veils.veil_of("x", ["PRIVATE set"]), "blur")
        media_veils.change({"items": {"x": None, "loras:0:x.safetensors": "hide"}, "tags": {"private set": "hide"}})
        self.assertEqual(media_veils.veil_of("loras:0:x.safetensors"), "hide")

    def test_gallery_leaves_out_hidden_and_marks_blurred(self):
        self.assertEqual(self.names(), {"a.png": None, "b.png": None, "set/c.png": None})
        b = self.out / "b.png"
        media_ratings.write([(str(b), media_ratings.stamp(b.stat()))], None, ["Beach"])
        media_veils.change({"items": {"output:a.png": "hide", "output:set/c.png": "blur"}})
        self.assertEqual(self.names(), {"b.png": None, "set/c.png": "blur"})
        # A tag hides every picture that carries it; the demo mode never shows a blurred one.
        media_veils.change({"tags": {"beach": "hide"}})
        self.assertEqual(self.names(), {"set/c.png": "blur"})
        self.assertEqual(self.names(mode="sfw"), {})
        listing = gallery_routes._gallery_listing(str(self.out), True, "")
        self.assertEqual([image["filename"] for image in listing], ["c.png"])

    def test_ai_tools_skip_hidden_pictures(self):
        c, b = self.out / "set" / "c.png", self.out / "b.png"
        media_ratings.write([(str(b), media_ratings.stamp(b.stat()))], None, ["Beach"])
        self.assertFalse(media_veils.hidden_output("set/c.png", str(c)))
        media_veils.change({"items": {"output:set/c.png": "hide"}, "tags": {"beach": "hide"}})
        self.assertTrue(media_veils.hidden_output("set/c.png", str(c)))
        self.assertTrue(media_veils.hidden_output("b.png", str(b)))
        self.assertFalse(media_veils.hidden_output("a.png", str(self.out / "a.png")))

    def test_rating_lookup_carries_the_veil(self):
        media_veils.change({"items": {"output:set/c.png": "blur", "output:a.png": "hide"}})
        found = media_ratings.lookup([{"type": "output", "filename": "c.png", "subfolder": "set"},
                                      {"type": "output", "filename": "a.png"},
                                      {"type": "output", "filename": "b.png"}])
        self.assertEqual([item.get("veil") for item in found], ["blur", "hide", None])

    def test_ai_tools_skip_hidden_models(self):
        base = self.root / "loras"
        (base / "set").mkdir(parents=True)
        model = base / "set" / "Ink.safetensors"
        model.write_bytes(b"x")
        self.assertFalse(media_veils.hidden_model("loras", 0, str(base), str(model)))
        media_veils.change({"items": {"loras:0:set/Ink.safetensors": "blur"}})
        self.assertFalse(media_veils.hidden_model("loras", 0, str(base), str(model)))
        media_veils.change({"items": {"loras:0:set/Ink.safetensors": "hide"}})
        self.assertTrue(media_veils.hidden_model("loras", 0, str(base), str(model)))
        media_veils.change({"items": {"loras:0:set/Ink.safetensors": None}, "tags": {"style": "hide"}})
        with patch("api.metadata.get_metadata", return_value={"civitai_tags": ["Style"]}):
            self.assertTrue(media_veils.hidden_model("loras", 0, str(base), str(model)))

    def test_backup_takes_and_checks_the_veils(self):
        self.assertIs(media_veils.BACKUP_FILES["veils.json"], media_veils)
        with self.assertRaises(ValueError):
            media_veils.validate({"items": {"output:a.png": "peek"}, "tags": {}})


if __name__ == "__main__":
    unittest.main()
