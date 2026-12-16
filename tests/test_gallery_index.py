"""No developer output directory, network, model loading or pixel decoding."""
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
import zlib

from api import gallery_fields as fields, gallery_index as index, image_search, media_ratings, sandbox


def chunk(name, data):
    return struct.pack(">I4s", len(data), name) + data + b"\0" * 4


def fixture(w, h, prompt):
    return (image_search.PNG_SIGNATURE + chunk(b"IHDR", struct.pack(">II", w, h) + b"\0" * 5)
            + chunk(b"tEXt", b"prompt\0" + json.dumps(prompt).encode()) + chunk(b"IDAT", b"no pixels"))


def node(kind, **inputs):
    return {"class_type": kind, "inputs": inputs}


GRAPH = {"1": node("UNETLoader", unet_name="set/Anima.gguf"),
         "2": node("KSampler", sampler_name="euler", positive=["3", 0], negative=["4", 0]),
         "3": node("CLIPTextEncode", text="winter street, silver"),
         "4": node("ConditioningCombine", conditioning_1=["5", 0], conditioning_2=["4", 0]),
         "5": node("CLIPTextEncode", text="fog"),
         "6": node("Power Lora Loader", lora_1={"on": True, "lora": "Ink.safetensors"},
                   lora_2={"on": False, "lora": "Off.safetensors"})}


class GalleryTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.out = self.root / "output"
        self.out.mkdir()
        context = patch.object(sandbox, "real_user_directory", return_value=str(self.root))
        context.start()
        self.addCleanup(context.stop)
        index._pending.clear()
        index._text.clear()
        index._used = 0

    def search(self, **args):
        result = index.search(str(self.out), args)
        while result["progress"]:
            args["cursor"] = result["cursor"]
            result = index.search(str(self.out), args)
        return result

    def test_query_and_file_cache(self):
        path = self.out / "pic.png"
        path.write_bytes(fixture(620, 940, GRAPH))
        (self.out / "unknown.jpeg").write_bytes(b"not readable")
        media_ratings.write([(str(path), media_ratings.stamp(path.stat()))], "sensitive", ["Study"])
        filters = {"shape": ["tall"], "minHeight": 940, "maxWidth": 620, "models": ["other", "anima"],
                   "loras": ["Ink"], "sampler": ["Euler"], "positive": ["winter street"], "negative": ["fog"],
                   "ratings": ["sensitive"], "tags": ["study"], "formats": ["png"]}
        with patch("PIL.Image.open", side_effect=AssertionError("decoder used")):
            self.assertEqual(self.search(filters=filters)["total"], 1)
            with patch.object(fields, "read", side_effect=AssertionError("not cached")):
                self.assertEqual(self.search(filters=filters, terms=["Ink"])["total"], 1)
                for k, v in (("positive", ["fog"]), ("negative", ["winter"]), ("loras", ["Off"]), ("shape", ["wide"])):
                    self.assertEqual(self.search(filters={**filters, k: v})["total"], 0)
                index._text.clear()
                index._used = 0
                self.assertEqual(self.search(filters={"models": ["anima"]})["total"], 1)
        self.assertEqual(self.search(mode="sfw")["total"], 0)
        self.assertEqual(self.search(mode="hide")["total"], 2)
        self.assertEqual(self.search(filters={"formats": ["jpg"]})["total"], 1)
        self.assertEqual(self.search(filters={"formats": ["jpg"]}, hide=["jpg"])["total"], 0)
        for db in self.root.rglob("*.sqlite"):
            self.assertNotIn(b"winter street", db.read_bytes())
        path.write_bytes(fixture(1200, 700, {}))
        fresh = self.search(filters={"shape": ["wide"]}, refresh=True)
        self.assertEqual(fresh["images"][0]["rating"], "unknown")
        self.assertEqual(self.search(filters={"models": ["anima"]})["total"], 0)

    def test_gallery_picker_uses_whole_paths_and_or_within_each_kind(self):
        (self.out / "one.png").write_bytes(fixture(620, 940, GRAPH))
        (self.out / "two.png").write_bytes(fixture(620, 940, {
            "1": node("UNETLoader", unet_name="other/Anima.gguf"),
            "2": node("LoraLoader", lora_name="Pink.safetensors")}))
        files = {"modelFiles": ["absent.ckpt", r"SET\anima.gguf"], "loraFiles": ["ink.safetensors", "other.sft"]}
        self.assertEqual(self.search(filters=files)["total"], 1)
        with patch.object(fields, "read", side_effect=AssertionError("must reuse facts")):
            self.assertEqual(self.search(filters={"loraFiles": ["Ink.safetensors"]})["total"], 1)
            self.assertEqual(self.search(filters={**files, "modelFiles": ["other/Anima.gguf"]})["total"], 0)
            self.assertEqual(self.search(filters={**files, "models": ["other"], "loras": ["pink"]})["total"], 2)
            self.assertEqual(self.search(filters={"modelFiles": ["Anima.gguf"]})["total"], 0)
        (self.out / "third.png").write_bytes(image_search.PNG_SIGNATURE + chunk(
            b"tEXt", b"parameters\0night <lora:ink:1>\nSteps: 12, Model: Anima"))
        self.assertEqual(self.search(filters=files, refresh=True)["total"], 2)
        with self.assertRaises(ValueError):
            index.validate({"modelFiles": ["example"] * 33})

    def test_imports_and_limits(self):
        parsed = fields.extract({"parameters": "night <lora:art:1>\nNegative prompt: rain\nSteps: 12, Sampler: DPM, Model: q"})
        self.assertEqual(parsed["negative"], ["rain"])
        self.assertEqual(parsed["models"], ["q"])
        self.assertEqual(parsed["loras"], ["art"])
        self.assertEqual(parsed["sampler"], ["DPM"])
        graph = {"nodes": [{"id": 2, "type": "CheckpointLoaderSimple", "widgets_values": ["m.ckpt"]}]}
        self.assertEqual(fields.extract({"workflow": json.dumps(graph)})["models"], ["m.ckpt"])
        path = self.out / "large.png"
        path.write_bytes(image_search.PNG_SIGNATURE + chunk(b"zTXt", b"prompt\0\0" + zlib.compress(b"x" * 20000)))
        with patch.object(image_search, "MAX_CHUNK_BYTES", 256):
            self.assertEqual(image_search.read_png_text(path), {})
        for bad in ({"minWidth": 10, "maxWidth": 2}, {"models": "a"}, {"tags": ["x"] * 33}):
            with self.assertRaises(ValueError):
                index.validate(bad)

    def test_ten_thousand_before_paging(self):
        rows = [{"filename": f"{i}.png", "subfolder": "", "media_type": "image", "mtime": i, "stamp": str(i)}
                for i in range(10000, 0, -1)]
        with patch.object(index, "_gallery_page_source", return_value=(rows, False)), patch.object(
                fields, "read", side_effect=AssertionError("unnecessary header read")):
            result = self.search(filters={"from": 200, "to": 9200, "formats": ["png"], "ratings": ["unknown"]}, page=2)
            self.assertEqual((result["total"], result["pages"]), (9000, 180))
            self.assertEqual(result["images"][0]["filename"], "9149.png")
            self.assertEqual(self.search(mode="sfw")["total"], 0)

    def test_model_tag_join_requires_exact_hash_and_follows_sidecar_changes(self):
        models = self.root / "models"
        models.mkdir()
        (models / "renamed.sft").write_bytes(b"fixture")
        info = models / "renamed.info"
        digest = "a" * 64
        page = {"model": {"tags": ["Ink wash"]}, "files": [{"hashes": {"SHA256": digest}}]}
        info.write_text(json.dumps(page))
        images = [("exact", digest.upper()), ("renamed", "b" * 64), ("partial", digest[:10])]
        for name, recorded in images:
            workflow = {"extra": {"anomalous_hashes": {"1_renamed.sft": {"hash": recorded}}}}
            payload = fixture(200, 100, GRAPH)
            # Keep IHDR as the first chunk for the dimension filter.
            (self.out / (name + ".png")).write_bytes(payload[:33] + chunk(
                b"tEXt", b"workflow\0" + json.dumps(workflow).encode()) + payload[33:])
        filters = {"shape": ["wide"], "modelTags": ["ink WASH", "other"]}
        with patch.object(index.folder_paths, "get_folder_paths", return_value=[str(models)]), \
                patch("PIL.Image.open", side_effect=AssertionError("decoder used")):
            self.assertEqual(index.search(str(self.out), {"suggest": "modelTags"}), {"modelTags": ["Ink wash"]})
            answer = self.search(filters=filters)
            self.assertEqual([row["filename"] for row in answer["images"]], ["exact.png"])
            self.assertEqual(answer["images"][0]["tags"], [])
            self.assertEqual(answer["images"][0]["rating"], "unknown")
            index._text.clear()
            with patch.object(fields, "read", side_effect=AssertionError("reread PNG")):
                self.assertEqual(self.search(filters=filters)["total"], 1)
                self.assertEqual(self.search(filters={"tags": ["Ink wash"]})["total"], 0)
                page["model"]["tags"] = ["New label"]
                info.write_text(json.dumps(page))
                self.assertEqual(self.search(filters=filters)["total"], 0)
                self.assertEqual(self.search(filters={"modelTags": ["new label"]})["total"], 1)
                page["anomalous_link"] = {"site": "civitai", "check": "mismatch"}
                info.write_text(json.dumps(page))
                self.assertEqual(self.search(filters={"modelTags": ["new label"]})["total"], 0)

    def test_prompt_review_is_opt_in_positive_only_and_manual_marks_win(self):
        yes = self.out / "review.png"
        no = self.out / "nsfw.png"
        yes.write_bytes(fixture(32, 32, {**GRAPH, "3": node("CLIPTextEncode", text="(NSFW:1.1)")}))
        no.write_bytes(fixture(32, 32, {**GRAPH, "5": node("CLIPTextEncode", text="nsfw"),
                                         "8": node("CLIPTextEncode", text="nude")}))
        items = [{"filename": path.name, "type": "output"} for path in (yes, no)]
        with patch.object(index.folder_paths, "get_output_directory", return_value=str(self.out)):
            with patch.object(fields, "read_png_text", side_effect=AssertionError("implicit scan")):
                self.assertNotIn("promptHint", media_ratings.lookup(items)[0])
                self.assertEqual(self.search()["total"], 2)
            results = media_ratings.lookup(items, True)
            self.assertEqual([v["promptHint"] for v in results], [True, False])
            self.assertEqual([v["rating"] for v in results], ["unknown", "unknown"])
            self.assertEqual(self.search(filters={"review": True}, mode="sfw")["total"], 0)
            hits = self.search(filters={"review": True})["images"]
            self.assertEqual([row["filename"] for row in hits], [yes.name])
            with patch.object(fields, "read_png_text", side_effect=AssertionError("uncached")):
                self.assertTrue(media_ratings.lookup(items, True)[0]["promptHint"])
                media_ratings.write([(str(yes), results[0]["stamp"])], "safe")
                self.assertNotIn("promptHint", media_ratings.lookup(items, True)[0])
                self.assertEqual(self.search(filters={"review": True})["total"], 0)
            yes.write_bytes(fixture(64, 64, GRAPH))
            self.assertFalse(media_ratings.lookup(items, True)[0]["promptHint"])
        self.assertFalse(fields.prompt_hint(["no nsfw, not nude, nudely, non-nude, 不要全裸"]))
        self.assertTrue(fields.prompt_hint(["a, R-18"]))
        self.assertTrue(fields.prompt_hint(["全裸"]))
        with self.assertRaises(ValueError):
            index.validate({"review": "yes"})

    def test_cold_work_is_resumable(self):
        for n in range(8):
            (self.out / f"{n}.png").write_bytes(fixture(42, 42, GRAPH))
        with patch.object(index, "_BATCH", 3), patch.object(index.time, "monotonic", side_effect=range(100)):
            result = index.search(str(self.out), {"filters": {"shape": ["square"]}})
            self.assertEqual(result["progress"], {"done": 3, "total": 8})
            final = self.search(filters={"shape": ["square"]}, cursor=result["cursor"])
            self.assertEqual(final["total"], 8)
