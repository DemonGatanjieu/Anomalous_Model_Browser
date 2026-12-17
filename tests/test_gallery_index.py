"""No developer output directory, network, model loading or pixel decoding."""
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
import zlib

from api import gallery_fields as fields, gallery_index as index, image_search, media_ratings, rating_rules, sandbox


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
        index._tag_jobs.clear()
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
            result = self.search(filters={"from": 200, "to": 9200, "formats": ["png"]}, page=2)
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

    def rules(self, **edits):
        state = rating_rules.settings()
        return rating_rules.settings({"scope": "gallery", "config": {**state["config"]["gallery"], **edits},
                                      "revision": state["revision"]})

    def test_shared_rule_priority_revision_and_warm_cache(self):
        yes = self.out / "rule.png"
        no = self.out / "nsfw.png"
        yes.write_bytes(fixture(32, 32, {**GRAPH, "3": node("CLIPTextEncode", text="(Moon_Rise:1.1), silver")}))
        no.write_bytes(fixture(32, 32, {**GRAPH, "3": node("CLIPTextEncode", text="winter"),
                                         "5": node("CLIPTextEncode", text="nsfw"),
                                         "8": node("CLIPTextEncode", text="nude")}))
        items = [{"filename": path.name, "type": "output"} for path in (yes, no)]
        with patch.object(index.folder_paths, "get_output_directory", return_value=str(self.out)):
            cached = self.search(filters={"ratings": ["adult"]})
            self.assertEqual(cached["total"], 0)
            index._text.clear()
            with patch.object(fields, "read_png_text", side_effect=AssertionError("must use warm index")):
                self.rules(sensitive=["silver"], adult=["moon rise"])
                rows = self.search(filters={"ratings": ["adult"]}, cursor=cached["cursor"])["images"]
                self.assertEqual([i["filename"] for i in rows], [yes.name])
                self.assertTrue(rows[0]["automatic"])
                results = media_ratings.lookup(items)
                self.assertEqual([v["rating"] for v in results], ["adult", "unknown"])
                self.assertEqual(results[0]["why"], {"by": "prompt", "word": "moon rise"})
                self.assertNotIn("why", results[1])
                # Made a model's cover, a picture takes the rating its prompt gives it.
                self.assertEqual(media_ratings.source_rating(str(yes)), "adult")
                self.assertEqual(self.search(mode="sfw")["total"], 0)
                self.assertEqual(self.search(mode="hide")["total"], 1)
                # Custom: each level its own choice. Hiding unrated still shows one the prompt rates.
                for custom, total in (({"adult": "hide"}, 1), ({"unknown": "hide"}, 1),
                                      ({"unknown": "hide", "adult": "hide"}, 0), ({"adult": "blur"}, 2)):
                    self.assertEqual(self.search(mode="custom", custom=custom)["total"], total, custom)
                for bad in (None, {"adult": "peek"}, {"safe": "hide"}):
                    with self.assertRaises(ValueError):
                        index.search(str(self.out), {"mode": "custom", "custom": bad})
                self.rules(enabled=False)
                self.assertEqual(media_ratings.lookup(items)[0]["rating"], "unknown")
                self.assertEqual(self.search(filters={"ratings": ["adult"]})["total"], 0)
                self.rules(enabled=True, adult=[])
                self.assertEqual(media_ratings.lookup(items)[0]["rating"], "sensitive")
                self.assertEqual(self.search(filters={"ratings": ["sensitive"]})["total"], 1)
                media_ratings.write([(str(yes), results[0]["stamp"])], "safe")
                self.assertEqual(media_ratings.lookup(items)[0]["rating"], "safe")
                self.assertEqual(self.search(mode="sfw")["total"], 1)
            yes.write_bytes(fixture(64, 64, GRAPH))
            self.assertEqual(media_ratings.lookup(items)[0]["rating"], "sensitive")
        with self.assertRaises(ValueError):
            index.validate({"review": True})

    def test_cover_never_enters_the_prompt_index_and_rules_do_not_cross(self):
        cover, output = self.root / "sample.preview.png", self.out / "gallery.png"
        image = fixture(32, 32, {**GRAPH, "3": node("CLIPTextEncode", text="nsfw")})
        for path in (cover, output):
            path.write_bytes(image)
        info = self.root / "sample.info"
        refs = [{"type": "loras", "filename": cover.name}, {"type": "output", "filename": output.name}]
        import hashlib
        # Model tags count only for the scan's own cover that Civitai left unrated (media_ratings._cover_rating).
        own = hashlib.sha256(image).hexdigest()
        tagged = lambda *tags: info.write_text(json.dumps({"anomalous_cover_sha256": own, "images": [{"url": "a"}],
                                                           "model": {"tags": list(tags)}}))

        def resolve(item):
            return (str(output), True) if item["type"] == "output" else (str(cover), False)

        def check(expected):
            values = media_ratings.lookup(refs)
            self.assertEqual([v["rating"] for v in values], expected)
            for row in values:
                self.assertEqual(bool(row.get("automatic")), row["rating"] != "unknown")

        with patch.object(media_ratings, "resolve", side_effect=resolve), \
                patch.object(index.folder_paths, "get_output_directory", return_value=str(self.out)):
            with patch.object(index, "rate_batch", side_effect=AssertionError("cover sent for prompt analysis")):
                self.assertEqual(media_ratings.lookup(refs[:1])[0]["rating"], "unknown")
            check(["unknown", "adult"])
            tagged("Bikini", "NSFW")
            check(["adult", "adult"])
            before = rating_rules.settings()
            changed = rating_rules.settings({"scope": "models", "revision": before["revision"],
                                             "config": {**before["config"]["models"], "blocked": ["nsfw"]}})
            self.assertNotEqual(changed["revision"], before["revision"])
            with self.assertRaises(FileExistsError):
                rating_rules.settings({"scope": "gallery", "revision": before["revision"], "config": rating_rules.DEFAULT})
            check(["sensitive", "adult"])
            self.rules(enabled=False)
            check(["sensitive", "unknown"])
            self.assertEqual(self.search(filters={"ratings": ["adult"]})["total"], 0)
            self.assertEqual(self.search(mode="sfw")["total"], 0)
            tagged("not bikini", "nsfw")
            check(["unknown", "unknown"])
            tagged("Ink_Wash")
            custom = {**rating_rules.DEFAULT, "builtin": False, "sensitive": ["ink wash"]}
            rating_rules.settings({"scope": "models", "revision": rating_rules.settings()["revision"], "config": custom})
            check(["sensitive", "unknown"])
            with patch.object(sandbox, "is_on", return_value=True):
                self.assertEqual(rating_rules.Policy(scope="models").classify(["ink wash"]), "unknown")

    def test_terms_negations_builtins_and_sandbox(self):
        tags = rating_rules.terms
        policy = rating_rules.Policy()
        self.assertEqual(tags(["(Winter_Street:1.25), winter street, [WINTER STREET], <lora:file:1>"]), ["winter street"])
        self.assertEqual(policy.classify(tags(["no nsfw, not nude, nudely, non-nude, 不要全裸, without nudity"])), "unknown")
        for word in ["(NSFW:1.1)", "a, R-18", "全裸", "lingerie, nude"]:
            self.assertEqual(policy.classify(tags([word])), "adult")
        self.assertEqual(policy.apply({"manual": "unknown"}, ["nsfw"], "sensitive")["rating"], "sensitive")
        self.assertEqual(policy.apply({"manual": "safe"}, ["nsfw"], "adult")["rating"], "safe")
        self.rules(blocked=["nsfw"])
        self.assertEqual(rating_rules.Policy().classify(["nsfw"]), "unknown")
        before = self.rules(builtin=False, sensitive=["private_word"])
        with patch.object(sandbox, "is_on", return_value=True):
            self.assertNotIn("private word", rating_rules.settings()["config"]["gallery"]["sensitive"])
            with self.assertRaises(FileExistsError):
                rating_rules.settings(before)
            self.rules(adult=["other"])
        self.assertEqual(rating_rules.settings()["config"], before["config"])

    def test_counts_per_image_incremental_and_private(self):
        def stats(**data):
            result = index.tag_stats(str(self.out), data)
            while result["progress"]:
                result = index.tag_stats(str(self.out), {**data, "cursor": result["cursor"]})
            return result
        for i, desc in enumerate(["(Moon_Rise:1.1), moon rise, lake", "Moon Rise, sun", "stars"]):
            (self.out / f"{i}.png").write_bytes(fixture(32, 32, {**GRAPH, "3": node("CLIPTextEncode", text=desc)}))
        path = self.out / "0.png"
        media_ratings.write([(str(path), media_ratings.stamp(path.stat()))], add=["Personal"])
        with patch("PIL.Image.open", side_effect=AssertionError("pixels")), patch.object(index, "_BATCH", 1):
            result = stats()
            self.assertEqual(result["promptTags"][0], ["moon rise", 2])
            self.assertNotIn("fog", dict(result["promptTags"]))
            self.assertEqual(result["tags"], [["Personal", 1]])
            path.unlink()
            with patch.object(fields, "read", side_effect=AssertionError("unchanged")):
                updated = stats()
                self.assertEqual(updated["tags"], [])
                self.assertEqual(stats(cursor=updated["cursor"], query="moon")["promptTags"], [["moon rise", 1]])
                hit = self.search(filters={"promptTags": ["moon rise"]}, refresh=True)
                self.assertEqual(hit["total"], 1)
                self.assertNotIn("promptTags", hit["images"][0])
        from api import local_guard, mcp_server, mcp_tools
        self.rules(adult=["private-marker", "sun"])
        with patch.object(index.folder_paths, "get_output_directory", return_value=str(self.out)), \
                patch.object(mcp_tools, "_kept_lookup", return_value={}):
            response = mcp_tools.search_images()
            self.assertTrue(response["images"])
            self.assertEqual(set(response["images"][0]), {"image", "created"})
            for value in ("private-marker", "promptTags", "automatic", "rating", "moon rise"):
                self.assertNotIn(value, json.dumps(response))
        tools = mcp_server._tool_list(True)["tools"]
        self.assertEqual(len(tools), 52)
        for name in ("gallery_tags", "rating_rules"):
            self.assertTrue(local_guard.needs_local("POST", "/anomalous/" + name))
            self.assertNotIn(name, json.dumps(tools))
            with patch.object(sandbox, "is_on", return_value=True):
                self.assertFalse(sandbox.needs_check("POST", "/anomalous/" + name))

    def test_cached_ten_thousand_rule_and_tag_results_are_paginated(self):
        import zlib
        rows = [{"filename": f"{i}.png", "subfolder": "", "media_type": "image", "mtime": i, "stamp": "1"}
                for i in range(10000)]
        hot = zlib.compress(b'{"promptTags":["night","lake"]}')
        cold = zlib.compress(b'{"promptTags":["lake"]}')
        root = self.out.resolve()
        known = {media_ratings.key(str(root / item["filename"])): ("1", hot if i % 2 else cold)
                 for i, item in enumerate(rows)}
        self.rules(adult=["night"])
        with patch.object(index, "_gallery_page_source", return_value=(rows, False)), \
                patch.object(index, "_stored", return_value=known), \
                patch.object(fields, "read_png_text", side_effect=AssertionError("unnecessary metadata read")):
            result = self.search(filters={"ratings": ["adult"], "promptTags": ["lake"]}, page=2)
            self.assertEqual(result["total"], 5000)
            self.assertEqual(result["images"][0]["filename"], "101.png")
            self.assertEqual(self.search(mode="hide")["total"], 5000)
            state = index.tag_stats(str(self.out), {})
            while state["progress"]:
                state = index.tag_stats(str(self.out), {"cursor": state["cursor"]})
            self.assertEqual(state["promptTags"], [["lake", 10000], ["night", 5000]])

    def test_cold_work_is_resumable(self):
        for n in range(8):
            (self.out / f"{n}.png").write_bytes(fixture(42, 42, GRAPH))
        with patch.object(index, "_BATCH", 3), patch.object(index.time, "monotonic", side_effect=range(100)):
            result = index.search(str(self.out), {"filters": {"shape": ["square"]}})
            self.assertEqual(result["progress"], {"done": 3, "total": 8})
            final = self.search(filters={"shape": ["square"]}, cursor=result["cursor"])
            self.assertEqual(final["total"], 8)
