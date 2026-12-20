"""Hiding and blurring single pictures, models and tags: the store, the Gallery, rating lookups and the
AI tools. No developer output directory or network."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import folder_paths

from api import backup, gallery_index as index, gallery_routes, media_ratings, media_veils, sandbox, veil_tags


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
        result = media_veils.change({"items": {"output:a.png": "hide"}, "modelTags": {" Private  Set ": "blur"}, "galleryTags": {" Beach ": "cover"}})
        self.assertEqual(result, {"items": {"output:a.png": "hide"}, "modelTags": {"private set": "blur"}, "galleryTags": {"beach": "cover"}})
        self.assertEqual(json.loads((self.root / "anomalous" / "content-rules" / "veils.json").read_text("utf-8")), result)
        # Models and Gallery tag pools stay strictly isolated; legacy gallery "cover" normalizes to "hide".
        self.assertEqual(media_veils.veil_of("loras:0:x.safetensors", ["PRIVATE set"]), "blur")
        self.assertIsNone(media_veils.veil_of("output:b.png", ["PRIVATE set"]))
        self.assertEqual(media_veils.veil_of("output:b.png", ["beach"]), "hide")
        self.assertIsNone(media_veils.veil_of("loras:0:x.safetensors", ["beach"]))
        # Legacy single-`tags` files still validate and migrate cleanly into both scopes.
        self.assertEqual(media_veils.validate({"items": {}, "tags": {" Legacy ": "blur"}}),
                         {"items": {}, "modelTags": {"legacy": "blur"}, "galleryTags": {"legacy": "blur"}})
        media_veils.change({"items": {"output:a.png": None}})
        self.assertEqual(media_veils.state()["items"], {})
        for bad in ({"items": {"output:a.png": "show"}}, {"items": {"../x": "hide"}}, {"items": {"output:../a.png": "hide"}},
                    {"modelTags": {"": "hide"}}, {"galleryTags": {"": "hide"}}, {"other": {}}, {"items": {"loras": "hide"}}):
            with self.assertRaises(ValueError):
                media_veils.change(bad)
        media_veils.change({"items": {"x": None, "loras:0:x.safetensors": "hide"}, "modelTags": {"private set": "hide"}})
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

    def test_cover_keeps_it_out_of_the_grid_and_gone_lists_only_hide(self):
        media_veils.change({"items": {"output:a.png": "hide", "output:b.png": "cover", "output:set/c.png": "blur"}})
        # Legacy gallery "cover" normalizes to "hide": excluded from normal listings & AI, recoverable in `gone`.
        self.assertEqual(self.names(), {"set/c.png": "blur"})
        self.assertEqual({image["filename"]: image.get("veil") for image in gallery_routes._gallery_listing(str(self.out), True, "")},
                         {"c.png": "blur"})
        self.assertTrue(media_veils.hidden_output("b.png", str(self.out / "b.png")))
        # The 「不显示」 view: only those, whatever their rating or the shield, never in a demo.
        self.assertEqual(self.names(gone=True), {"a.png": "gone", "b.png": "gone"})
        self.assertEqual(self.names(gone=True, mode="hide"), {"a.png": "gone", "b.png": "gone"})
        with self.assertRaises(ValueError):
            index.search(str(self.out), {"gone": True, "mode": "sfw"})
        # The strongest wins: gallery "cover" becomes "hide", while models keep distinct "cover" vs "hide".
        media_veils.change({"tags": {"beach": "cover"}})
        self.assertEqual(media_veils.veil_of("output:set/c.png", ["Beach"]), "hide")
        self.assertEqual(media_veils.veil_of("output:a.png", ["Beach"]), "hide")
        self.assertEqual(media_veils.model_veil("loras", 0, "/set/x.safetensors", ["beach"]), "cover")
        self.assertEqual(media_veils.model_veil("loras", 0, "set/y.safetensors", ()), "")
        base = self.root / "loras"
        base.mkdir(parents=True, exist_ok=True)
        model = base / "covered.safetensors"
        model.write_bytes(b"x")
        media_veils.change({"items": {"loras:0:covered.safetensors": "cover"}})
        self.assertFalse(media_veils.hidden_model("loras", 0, str(base), str(model)))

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

    def test_tag_suggestions_from_veiled_items_then_common(self):
        a, b, c = self.out / "a.png", self.out / "b.png", self.out / "set" / "c.png"
        for path, tags in ((a, ["Beach", "Sunset"]), (b, ["beach", "City"]), (c, ["City"])):
            media_ratings.write([(str(path), media_ratings.stamp(path.stat()))], None, tags)
        models = [("loras", 0, str(self.root), str(self.root / "Ink.safetensors"))]
        tags = {"Ink.safetensors": ["Style", "City"]}
        media_veils.change({"items": {"output:a.png": "hide", "loras:0:Ink.safetensors": "blur"}, "tags": {"sunset": "hide"}})
        with patch.object(veil_tags, "_iter_search_models", return_value=models), \
                patch.object(veil_tags, "_model_tags", return_value=["Style", "City"]), \
                patch.object(veil_tags, "get_metadata", side_effect=lambda path: {"civitai_tags": tags[Path(path).name]}):
            found = veil_tags.suggestions()
            models_only_veil = veil_tags.suggestions(scope="models")
            gallery_only_veil = veil_tags.suggestions(scope="gallery")
            with patch.object(media_ratings, "marks", side_effect=AssertionError("read picture tags")):
                self.assertEqual(dict(veil_tags.suggestions(models_only=True)["common"]), {"style": 1, "city": 1})
                self.assertEqual(sorted(veil_tags.suggestions(scope="models")["near"]), [["City", 1], ["Style", 1]])
        # Scoped suggestions keep model Civitai tags and Gallery personal tags separate.
        self.assertEqual(sorted(models_only_veil["near"]), [["City", 1], ["Style", 1]])
        self.assertEqual(models_only_veil["common"], [])
        self.assertEqual(gallery_only_veil["near"], [["Beach", 1]])
        self.assertEqual(gallery_only_veil["common"], [["City", 2]])
        # What the hidden picture and the blurred model carry comes first; a veiled tag never shows.
        self.assertEqual(sorted(found["near"]), [["Beach", 1], ["City", 1], ["Style", 1]])
        self.assertEqual(found["common"], [])  # every common tag is already offered above
        media_veils.change({"items": {"output:a.png": None, "loras:0:Ink.safetensors": None}})
        with patch.object(veil_tags, "_iter_search_models", return_value=models), \
                patch.object(veil_tags, "get_metadata", side_effect=lambda path: {"civitai_tags": tags[Path(path).name]}):
            found = veil_tags.suggestions()
        self.assertEqual(found["near"], [])
        self.assertEqual(found["common"][0], ["City", 3])
        self.assertNotIn("Sunset", [tag for tag, _n in found["common"]])

    def test_backup_takes_and_checks_the_veils(self):
        self.assertIs(media_veils.BACKUP_FILES["veils.json"], media_veils)
        with self.assertRaises(ValueError):
            media_veils.validate({"items": {"output:a.png": "peek"}, "tags": {}})

    def test_include_hidden_ui_only_and_gone_rating_filter(self):
        a = self.out / "a.png"
        media_ratings.write([(str(a), media_ratings.stamp(a.stat()))], "adult", ["Private"])
        media_veils.change({"items": {"output:a.png": "hide"}})
        # Default / MCP listing still strictly drops hidden items (Option B).
        self.assertNotIn("a.png", self.names())
        self.assertTrue(media_veils.hidden_output("a.png", str(a)))
        # UI-only include_hidden keeps hidden item marked "hide", never in demo mode.
        self.assertEqual(self.names(include_hidden=True)["a.png"], "hide")
        with self.assertRaises(ValueError):
            index.search(str(self.out), {"include_hidden": True, "mode": "sfw"})
        # Gone view ignores shield rating filter so adult hidden items stay visible under Standard mode.
        self.assertEqual(self.names(gone=True, mode="hide", filters={"ratings": ["adult"]}), {"a.png": "gone"})
        # Subfolder search finds pictures inside nested folders.
        self.assertEqual(list(self.names(terms=["set"]).keys()), ["set/c.png"])

    def test_collect_gone_models_computes_veils_across_groups(self):
        from api import model_type_listing
        base = self.root / "loras"
        base.mkdir(parents=True, exist_ok=True)
        for name in ("a.safetensors", "b.safetensors"):
            (base / name).write_bytes(b"x")
        groups = {"groups": [{"group_id": "loras", "roots": [{"type": "loras", "path_idx": 0, "base_dir": str(base), "root_label": "loras"}]}]}
        fake_models = {
            "models": [
                {"type": "loras", "path_idx": 0, "subfolder": "", "filename": "a.safetensors", "file_path": str(base / "a.safetensors"), "metadata": {"civitai_tags": []}},
                {"type": "loras", "path_idx": 0, "subfolder": "", "filename": "b.safetensors", "file_path": str(base / "b.safetensors"), "metadata": {"civitai_tags": ["Secret"]}},
            ],
            "total": 2,
        }
        media_veils.change({"items": {"loras:0:a.safetensors": "hide"}, "modelTags": {"secret": "hide"}})
        with patch.object(model_type_listing, "get_active_model_groups", return_value=groups), \
                patch.object(model_type_listing, "walk_models", return_value=[(str(base), [], ["a.safetensors", "b.safetensors"])]), \
                patch.object(model_type_listing, "_collect_folder_models", return_value=fake_models):
            found = model_type_listing._collect_gone_models()
        self.assertEqual(found["total"], 2)
        self.assertEqual(found["by_group"], {"loras": 2})
        self.assertEqual([m["veil"] for m in found["models"]], ["hide", "hide"])

    def test_tag_stats_invalidates_on_veil_change(self):
        a = self.out / "a.png"
        media_ratings.write([(str(a), media_ratings.stamp(a.stat()))], None, ["SecretTag"])
        before = index.tag_stats(str(self.out), {})
        while before["progress"]:
            before = index.tag_stats(str(self.out), {"cursor": before["cursor"]})
        self.assertIn("SecretTag", [tag for tag, _ in before["tags"]])
        media_veils.change({"items": {"output:a.png": "hide"}})
        after = index.tag_stats(str(self.out), {"cursor": before["cursor"]})
        while after["progress"]:
            after = index.tag_stats(str(self.out), {"cursor": after["cursor"]})
        self.assertNotIn("SecretTag", [tag for tag, _ in after["tags"]])


if __name__ == "__main__":
    unittest.main()
