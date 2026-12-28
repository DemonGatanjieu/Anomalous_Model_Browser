"""The model details' Translate, and the meanings of a workflow's prompts (api/description_translation.py): paragraphs in pieces a provider takes, smaller
ones when only MyMemory answers, the answer kept for the same text and language, and nothing sent twice. The
providers are stand-ins; kept in a temporary folder."""
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import ai_tasks, description_translation as dt  # noqa: E402

TMP = tempfile.mkdtemp(prefix="amb_desc_tr_")


class TranslationTests(unittest.TestCase):
    def setUp(self):
        ai_tasks.tasks_dir = lambda: os.path.join(TMP, "ai_tasks")
        folder = os.path.join(TMP, "translations")
        for name in os.listdir(folder) if os.path.isdir(folder) else []:
            os.remove(os.path.join(folder, name))

    def test_pieces_cut_at_sentences(self):
        text = "One two three. " * 30
        parts = dt.pieces(text.strip(), 100)
        self.assertTrue(all(len(part) <= 100 for part in parts))
        self.assertEqual(" ".join(parts), text.strip())
        self.assertEqual(dt.pieces("x" * 250, 100), ["x" * 100, "x" * 100, "x" * 50], "a sentence too long is cut anywhere")
        tags = ", ".join(["silver hair", "red umbrella", "rainy street"] * 12)
        parts = dt.pieces(tags, 100)
        self.assertTrue(all(len(part) <= 100 and part.endswith(",") for part in parts[:-1]), "tags are cut between two of them")
        self.assertEqual(" ".join(parts), tags)

    def test_translated_once_and_kept(self):
        calls = []

        def chain(text, target):
            calls.append(text)
            return f"[{target}] {text}", "google", None

        with mock.patch.object(dt.translation_routes, "translate_chain", side_effect=chain):
            first = dt.translate(["Hello.", "", "World."], "zh-CN")
            again = dt.translate(["Hello.", "", "World."], "zh-CN")
        self.assertEqual(first["paragraphs"], ["[zh-CN] Hello.", "", "[zh-CN] World."])
        self.assertEqual((first["kept"], again["kept"], first["engine"]), (False, True, "google"))
        self.assertEqual(sorted(calls), ["Hello.", "World."], "the same text is not sent again")

    def test_a_long_piece_goes_small_when_only_mymemory_answers(self):
        def chain(text, target):
            if len(text) > dt.SMALL:
                raise RuntimeError("QUERY LENGTH LIMIT EXCEEDED")
            return text.upper(), "mymemory", None

        long = "Short sentence here. " * 40
        with mock.patch.object(dt.translation_routes, "translate_chain", side_effect=chain):
            done = dt.translate([long.strip()], "en")
        self.assertEqual(done["paragraphs"][0], long.strip().upper())

    def test_the_kept_ones_alone_and_once_more(self):
        with mock.patch.object(dt.translation_routes, "translate_chain", side_effect=AssertionError("sent")):
            self.assertEqual(dt.translate(["A cat."], "zh-CN", kept_only=True), {"paragraphs": [], "kept": False})
        answers = iter(["一只猫。", "一只小猫。"])
        with mock.patch.object(dt.translation_routes, "translate_chain", side_effect=lambda *_: (next(answers), "google", None)):
            dt.translate(["A cat."], "zh-CN")
            dt.translate(["A cat."], "zh-CN", fresh=True)
        kept = dt.translate(["A cat."], "zh-CN", kept_only=True)
        self.assertEqual((kept["paragraphs"], kept["kept"]), (["一只小猫。"], True))

    def test_the_provider_the_user_chose(self):
        with mock.patch.object(dt.translation_routes, "translate_by", return_value="一只猫。") as by, \
                mock.patch.object(dt.translation_routes, "translate_chain", side_effect=AssertionError("another one")):
            done = dt.translate(["A cat."], "zh-CN", "mymemory")
            by.assert_called_once_with("A cat.", "zh-CN", "mymemory")
            by.side_effect = dt.translation_routes.ProviderError("mymemory", "busy")
            with self.assertRaises(dt.translation_routes.ProviderError):
                dt.translate(["A dog."], "zh-CN", "mymemory")
        self.assertEqual(done["engine"], "mymemory")

    def test_only_so_many_are_kept(self):
        with mock.patch.object(dt, "MAX_KEPT", 3), \
                mock.patch.object(dt.translation_routes, "translate_chain", side_effect=lambda text, _: (text, "google", None)):
            for number in range(5):
                dt.translate([f"Cat {number}."], "zh-CN")
                time.sleep(0.002)  # kept in the order of their files' times
        self.assertEqual([dt.translate([f"Cat {number}."], "zh-CN", kept_only=True)["kept"] for number in range(5)], [False, False, True, True, True])

    def test_bad_requests(self):
        for paragraphs, target, words in (([], "zh-CN", "1 to"), (["a"], "fr", "target"), (["x" * 30001], "en", "over")):
            with self.assertRaisesRegex(ValueError, words):
                dt.translate(paragraphs, target)
        with self.assertRaisesRegex(ValueError, "provider"):
            dt.translate(["a"], "en", "elsewhere")


if __name__ == "__main__":
    unittest.main()
