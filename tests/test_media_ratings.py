"""Only synthetic files and a private user directory."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from api import media_ratings as ratings
from api import local_guard, sandbox


class RatingsTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for context in [patch.object(sandbox, "real_user_directory", return_value=str(self.root)),
                        patch.object(ratings.folder_paths, "get_output_directory", return_value=str(self.root))]:
            context.start()
            self.addCleanup(context.stop)

    def test_custom_choices(self):
        self.assertIsNone(ratings.custom_choices("hide", {"x": 1}))
        self.assertEqual(ratings.custom_choices("custom", {"adult": "hide", "manual": "show"}),
                         {"sensitive": "show", "adult": "hide", "unknown": "show"})
        for bad in (None, [], {"adult": "peek"}, {"safe": "show"}):
            with self.assertRaises(ValueError):
                ratings.custom_choices("custom", bad)
        own = ratings.custom_choices("custom", {"sensitive": "blur", "unknown": "hide"})
        self.assertEqual([ratings.visible("custom", r, own) for r in ("safe", "sensitive", "adult", "unknown")],
                         [True, True, True, False])

    def test_ratings(self):
        groups = {"safe": [1, "PG"], "adult": [8, 16, "x", "XXX", 9],
                  "sensitive": [2, 4, "PG-13", "PG13", "R", 7], "unknown": [0, True, 32, None]}
        for group, values in groups.items():
            for value in values:
                self.assertEqual(ratings.level(value), group, value)
        self.assertEqual(ratings.civitai({"model": {"nsfw": True}}), "sensitive")
        self.assertEqual(ratings.civitai({"nsfw": False}), "unknown")
        data = {"nsfwLevel": 4, "images": [{"url": "a", "nsfwLevel": 8}, {"url": "b", "nsfw": "PG"}]}
        self.assertEqual(ratings.example_ratings(data, ["b", "c", "a"]), ["safe", "sensitive", "adult"])
        self.assertFalse(ratings.visible("sfw", "unknown"))
        self.assertTrue(ratings.visible("hide", "sensitive"))
        self.assertFalse(ratings.visible("hide", "adult"))

    def test_batch_atomic_and_changed_files(self):
        files = [self.root / f"{n}.png" for n in range(2)]
        for path in files:
            path.write_bytes(b"original")
        items = [{"filename": p.name, "type": "output"} for p in files]
        versions = [dict(i, stamp=v["stamp"]) for i, v in zip(items, ratings.lookup(items))]
        ratings._apply({"items": versions, "rating": "safe", "add": ["Art", "Art"]})
        ratings._apply({"items": versions, "add": ["Ink"], "remove": ["Art"]})
        self.assertEqual(ratings.lookup(items)[0]["tags"], ["Ink"])
        old = files[1].stat()
        files[1].write_bytes(b"replacement")
        os.utime(files[1], ns=(old.st_atime_ns, old.st_mtime_ns))
        with self.assertRaises(ValueError):
            ratings._apply({"items": versions, "rating": "adult"})
        self.assertEqual([v["rating"] for v in ratings.lookup(items)], ["safe", "unknown"])
        self.assertEqual(files[0].read_bytes(), b"original")
        ratings._apply({"items": versions[:1], "rating": "unknown"})
        self.assertEqual(ratings.lookup(items)[0]["rating"], "unknown")

    def test_model_tag_fallback_and_priority(self):
        cover = self.root / "model.preview.png"
        cover.write_bytes(b"synthetic cover")
        info = self.root / "model.info"
        ref = {"type": "loras", "filename": cover.name}
        import hashlib, json
        own = hashlib.sha256(b"synthetic cover").hexdigest()
        scanned = lambda **more: info.write_text(json.dumps({"anomalous_cover_sha256": own, **more}))
        with patch.object(ratings, "resolve", return_value=(str(cover), False)):
            # A cover that can't be told apart is unrated: no tag is matched for it.
            info.write_text('{"nsfwLevel":1,"model":{"tags":["nsfw"]}}')
            self.assertEqual(ratings.lookup([ref])[0]["rating"], "unknown")
            self.assertNotIn("why", ratings.lookup([ref])[0])
            # The scan's own cover that Civitai left unrated: its model tags decide.
            scanned(images=[{"url": "a"}], model={"tags": ["nsfw"]})
            auto = ratings.lookup([ref])[0]
            self.assertEqual((auto["rating"], auto["automatic"]), ("adult", True))
            self.assertEqual(auto["why"], {"by": "tag", "word": "nsfw"})
            scanned(images=[{"url": "a", "nsfwLevel": 2}], model={"tags": ["nsfw"]})
            source = ratings.lookup([ref])[0]
            self.assertEqual(source["rating"], "sensitive")
            self.assertNotIn("automatic", source)
            scanned(images=[{"url": "a"}], model={"tags": ["nsfw"]})
            ratings.write([(str(cover), auto["stamp"])], "safe")
            manual = ratings.lookup([ref])[0]
            self.assertEqual(manual["rating"], "safe")
            self.assertEqual(manual["why"], {"by": "manual"})
            self.assertNotIn("automatic", manual)
            ratings.write([(str(cover), auto["stamp"])], "unknown")
            ratings.remember_cover(str(cover), "sensitive")
            self.assertEqual(ratings.lookup([ref])[0]["rating"], "sensitive")
            self.assertEqual(ratings.lookup([ref])[0]["why"], {"by": "gallery"})

    def test_cover_source_and_manual_priority(self):
        cover = self.root / "my.preview.png"
        cover.write_bytes(b"local cover")
        (self.root / "my.info").write_text('{"nsfwLevel":2}', encoding="utf-8")
        ref = {"type": "loras", "filename": cover.name}
        with patch.object(ratings, "resolve", return_value=(str(cover.resolve()), False)):
            self.assertEqual(ratings.lookup([ref])[0]["rating"], "unknown", "a local cover: yours to rate")
            ratings.remember_cover(str(cover), "safe")
            saved = ratings.lookup([ref])[0]
            self.assertEqual(saved["rating"], "safe")
            self.assertEqual(saved["manual"], "unknown")
            ratings.write([(str(cover), saved["stamp"])], "adult")
            self.assertEqual(ratings.lookup([ref])[0]["rating"], "adult")
            ratings.write([(str(cover), saved["stamp"])], "unknown")
            self.assertEqual(ratings.lookup([ref])[0]["rating"], "safe")
            cover.write_bytes(b"replacement cover")
            self.assertEqual(ratings.lookup([ref])[0]["rating"], "unknown", "replaced: yours to rate")

    def test_scan_cover_rated_by_its_own_example(self):
        import hashlib, json
        cover = self.root / "scan.preview.png"
        cover.write_bytes(b"first example")
        info = self.root / "scan.info"
        record = {"nsfwLevel": 2, "images": [{"nsfwLevel": 4}, {"url": "a", "nsfwLevel": 1}, {"url": "b", "nsfwLevel": 16}]}
        ref = {"type": "loras", "filename": cover.name}
        with patch.object(ratings, "resolve", return_value=(str(cover), False)):
            # No fingerprint: which example became the cover can't be told, so it is unrated.
            info.write_text(json.dumps(record), encoding="utf-8")
            self.assertEqual(ratings.lookup([ref])[0]["rating"], "unknown")
            self.assertNotIn("why", ratings.lookup([ref])[0])
            # The scan's own picture: the first example with a link. Safe there is safe, however
            # bold the model's other examples (and so its version's level) are.
            noted = dict(record, anomalous_cover_sha256=hashlib.sha256(b"first example").hexdigest())
            info.write_text(json.dumps(noted), encoding="utf-8")
            self.assertEqual(ratings.lookup([ref])[0]["rating"], "safe")
            self.assertEqual(ratings.lookup([ref])[0]["why"], {"by": "own"})
            # A red-site model never has a safe cover: at least sensitive.
            for red in ({"model": {"nsfw": True}}, {"nsfw": True}, {"model": {"nsfwLevel": 8}}):
                info.write_text(json.dumps(dict(noted, **red)), encoding="utf-8")
                self.assertEqual(ratings.lookup([ref])[0]["rating"], "sensitive", red)
                self.assertEqual(ratings.lookup([ref])[0]["why"], {"by": "red"}, red)
            info.write_text(json.dumps(dict(noted, model={"nsfw": True}, images=[{"url": "a", "nsfwLevel": 16}])), encoding="utf-8")
            self.assertEqual(ratings.lookup([ref])[0]["rating"], "adult")
            noted["images"][1]["nsfwLevel"] = 4
            info.write_text(json.dumps(noted), encoding="utf-8")
            self.assertEqual(ratings.lookup([ref])[0]["rating"], "sensitive")
            # Replaced by another picture: unrated, for you to decide.
            cover.write_bytes(b"your own picture")
            self.assertEqual(ratings.lookup([ref])[0]["rating"], "unknown")
            # A copy of Civitai's picture kept aside counts as the scan's picture.
            (self.root / "scan.civitai_bak.png").write_bytes(b"your own picture")
            self.assertEqual(ratings.lookup([ref])[0]["rating"], "sensitive")

    def test_a_cover_of_lora_manager_has_the_level_noted_for_it(self):
        import json
        cover, note, info = self.root / "Bold.webp", self.root / "Bold.metadata.json", self.root / "Bold.info"
        cover.write_bytes(b"its cover")
        ref = {"type": "loras", "filename": cover.name}

        def said(level=16, url="D:/loras/sub/Bold.webp", newer=-5, **more):
            note.write_text(json.dumps({"preview_url": url, "preview_nsfw_level": level, **more}), encoding="utf-8")
            stamp = os.path.getmtime(cover) - newer
            os.utime(note, (stamp, stamp))
            row = ratings.lookup([ref])[0]
            return row["rating"], row.get("why", {}).get("by")

        with patch.object(ratings, "resolve", return_value=(str(cover), False)):
            self.assertEqual(ratings.lookup([ref])[0]["rating"], "unknown", "no note: yours to rate")
            for level, rating in ((1, "safe"), (2, "sensitive"), (4, "sensitive"), (8, "adult"), (16, "adult")):
                self.assertEqual(said(level), (rating, "manager"))
            for level in (0, None, True, "", 32, [16]):
                self.assertEqual(said(level), ("unknown", None), level)
            # Noted for another picture: nothing is known of this one.
            for url in ("D:/loras/Bold.png", "D:/loras/Other.webp", "", None, 5):
                self.assertEqual(said(url=url), ("unknown", None), url)
            self.assertEqual(said(url="D:\\loras\\Bold.webp"), ("adult", "manager"))
            # Another picture in its place since: "safe" is no longer believed, what covers it is.
            self.assertEqual(said(1, newer=5), ("unknown", None))
            self.assertEqual(said(16, newer=5), ("adult", "manager"))
            # A model Civitai marks as adult has no safe cover, by either record.
            self.assertEqual(said(1, civitai={"model": {"nsfw": True}}), ("sensitive", "red"))
            info.write_text(json.dumps({"model": {"nsfw": True}, "images": [{"url": "a", "nsfwLevel": 1}]}), encoding="utf-8")
            self.assertEqual(said(1), ("sensitive", "red"))
            self.assertEqual(said(16), ("adult", "manager"), "with a record of AMB's own that is not about this picture")
            before = note.read_bytes()
            ratings.lookup([ref])
            self.assertEqual(note.read_bytes(), before, "only read")
            # Your own mark comes first; a broken or oversized note says nothing.
            row = ratings.lookup([ref])[0]
            ratings.write([(str(cover), row["stamp"])], "safe")
            self.assertEqual(said(16), ("safe", "manual"))
            ratings.write([(str(cover), row["stamp"])], "unknown")
            for text in ("{", "[]", json.dumps({"preview_url": "Bold.webp", "preview_nsfw_level": 16, "x": "y" * ratings.MAX_RECORD})):
                note.write_text(text, encoding="utf-8")
                self.assertEqual(ratings.lookup([ref])[0]["rating"], "unknown")

    def test_the_scans_own_cover_is_not_asked_of_lora_manager(self):
        import hashlib, json
        cover = self.root / "both.preview.png"
        cover.write_bytes(b"scan")
        (self.root / "both.info").write_text(json.dumps({"anomalous_cover_sha256": hashlib.sha256(b"scan").hexdigest(), "images": [{"url": "a", "nsfwLevel": 1}]}), encoding="utf-8")
        (self.root / "both.metadata.json").write_text(json.dumps({"preview_url": "x/both.preview.png", "preview_nsfw_level": 16}), encoding="utf-8")
        ref = {"type": "loras", "filename": cover.name}
        with patch.object(ratings, "resolve", return_value=(str(cover), False)):
            self.assertEqual(ratings.lookup([ref])[0]["why"], {"by": "own"})
            cover.write_bytes(b"picked in Lora-Manager")
            self.assertEqual(ratings.lookup([ref])[0]["why"], {"by": "manager"})

    def test_scope(self):
        self.assertTrue(local_guard.needs_local("POST", "/anomalous/media_marks"))
        self.assertFalse(local_guard.needs_local("POST", "/anomalous/media_marks/read"))
        with self.assertRaises(ValueError):
            ratings.resolve({"filename": "a.png", "type": "output", "subfolder": ".."})
        with self.assertRaises(ValueError):
            ratings.write([], "not-a-rating")
        with patch.object(sandbox, "is_on", return_value=True):
            self.assertFalse(ratings.marks())
