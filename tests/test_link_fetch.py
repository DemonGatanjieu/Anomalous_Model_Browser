"""Fill in from a link: reading the link, the guard on every web request, and what ModelScope's
and Civitai's answers become. No network: every answer, address lookup and picture is faked."""
import io
import json
import socket
import sys
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import link_civitai, link_guard, link_modelscope, link_text  # noqa: E402
from api.link_sources import parse_link, saved_links, source_links  # noqa: E402

PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 32
SHA_A = "9c3206bd487717d2cbc24059917d16833ae4b5e207bde5c450dcf19f59b01f8f"
SHA_B = "fe7c2d3eba8a030d6d0d3f21ac4e0f997c7461500777b62cfdd6e77cc3b24cb2"


def modelscope_record(**extra):
    """The shape ModelScope's /api/v1/models/{owner}/{name} answers with (its Data)."""
    record = {
        "Name": "Qwen-Image-3D-lora", "ChineseName": "3D 风格 LoRA", "AigcType": "LoRA",
        "AigcAttributes": json.dumps({"SubVisionFoundation": "QWEN_IMAGE_2_1"}), "SubVisionFoundation": "QWEN_IMAGE_2_1",
        "BaseModel": ["Qwen/Qwen-Image-2.1"], "TriggerWords": ["3D", "3D"],
        "Description": "现代 3D 人物 LoRA。\n推荐权重 0.8，步数 30。<script>alert(1)</script>",
        "ReadMeContent": "# 模型介绍\n\n* 类型：LoRA\n* [底模](https://modelscope.cn/models/Qwen/Qwen-Image-2.1)\n\n```python\nprint('<b>')\n```",
        "ModelInfos": {"safetensor": {"files": [
            {"name": "3D-lora_st1000.safetensors", "sha256": SHA_A, "size": 1000},
            {"name": "3D-lora_st2000.safetensors", "sha256": SHA_B, "size": 2000}]}},
        "MuseInfo": {"stableDiffusionSubVersionDesc": "Qwen-Image-2.1", "versions": [
            {"id": 2, "stableDiffusionSubVersion": "QWEN_IMAGE_2_1", "stableDiffusionSubVersionDesc": "Qwen-Image-2.1",
             "modelVersion": {"showName": "st2000", "triggerWords": "[\"3D\"]"},
             "coverImages": [{"url": "https://resources.modelscope.cn/cover-images/b.png"},
                             {"url": "https://evil.example.com/x.png"}, {"url": "http://resources.modelscope.cn/plain.png"}]},
            {"id": 1, "stableDiffusionSubVersion": "QWEN_IMAGE_2_1",
             "modelVersion": {"showName": "st1000"},
             "coverImages": [{"url": "https://www.modelscope.cn/models/o/n/resolve/master/_cover_images_/cover.png"}]}]},
    }
    record.update(extra)
    return record


def civitai_model():
    return {"id": 77, "name": "Glow", "type": "LORA", "nsfw": False, "description": "<p>Use weight 0.6-0.8</p>",
            "modelVersions": [
                {"id": 9, "name": "v2", "baseModel": "Illustrious", "trainedWords": ["glowstyle", " "],
                 "files": [{"name": "glow_v2.safetensors", "type": "Model", "sizeKB": 1, "hashes": {"SHA256": SHA_B.upper()}},
                           {"name": "data.zip", "type": "Training Data", "hashes": {"SHA256": "AB" * 32}}],
                 "images": [{"url": "https://image.civitai.com/a/b/width=450/1.jpeg", "type": "image"},
                            {"url": "https://image.civitai.com/a/b/2.mp4", "type": "video"}]},
                {"id": 8, "name": "v1", "baseModel": "Pony", "trainedWords": [], "files": [], "images": []}]}


class ReleaseCovers(unittest.TestCase):
    def test_saved_links_preserve_order_and_read_the_legacy_field(self):
        old = "https://modelscope.cn/aigc/models/team/ink/files?tab=files"
        same = "https://www.modelscope.cn/models/team/ink"
        other = "https://huggingface.co/team/ink"
        self.assertEqual(saved_links({"source_url": old}), [old])
        self.assertEqual(source_links([old, other, same, other]), [old, other])
        self.assertEqual(saved_links({"source_url": old, "source_urls": "damaged"}), [old])
        with self.assertRaises(ValueError):
            source_links([other, "javascript:void(0)"])

    def test_aigc_page_and_video_headers(self):
        link = parse_link("https://www.modelscope.cn/aigc/models/muse/Wan2.2-TI2V-5B-FP8/files?tab=readme")
        self.assertEqual(link["owner"], "muse")
        mp4 = bytes.fromhex("000000186674797069736f6d0000020069736f6d6d703432")
        self.assertEqual(link_guard.picture_type(mp4), ".mp4")
        self.assertEqual(link_guard.picture_type(bytes.fromhex("1a45dfa3874282847765626d")), ".webm")
        self.assertEqual(link_guard.picture_type(mp4.replace(b"isom", b"avif").replace(b"mp42", b"mif1")), "")
        self.assertEqual(link_guard.picture_type(bytes.fromhex("1a45dfa3") + b"garbage webm"), "")


class Response:
    def __init__(self, body, url, content_type="application/json", length=None):
        self.body, self.url = io.BytesIO(body), url
        self.headers = {"Content-Type": content_type, **({"Content-Length": str(length)} if length is not None else {})}

    def geturl(self):
        return self.url

    def read(self, limit=-1):
        return self.body.read(limit)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


PUBLIC = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("47.96.1.2", 443))]


class LinkTests(unittest.TestCase):
    def test_modelscope_page_links_in_their_common_forms(self):
        for url in ("https://modelscope.cn/models/MAILAND/majicflus_v1",
                    "https://www.modelscope.cn/models/MAILAND/majicflus_v1/summary",
                    "https://www.modelscope.cn/models/MAILAND/majicflus_v1/files?version=v1.0#readme",
                    "https://www.modelscope.cn/models/MAILAND/majicflus_v1/file/view/master/a.safetensors",
                    "HTTPS://WWW.MODELSCOPE.CN/models/MAILAND/majicflus_v1/"):
            link = parse_link(url)
            self.assertEqual((link["site"], link["owner"], link["name"], link["domain"]), ("modelscope", "MAILAND", "majicflus_v1", "modelscope.cn"), url)
            self.assertEqual(link["page"], "https://www.modelscope.cn/models/MAILAND/majicflus_v1")
        self.assertEqual(parse_link("https://www.modelscope.ai/models/o/n")["domain"], "modelscope.ai")
        self.assertEqual(parse_link("https://www.modelscope.cn/datasets/o/n")["error"], "not_model_page")
        self.assertEqual(parse_link("https://www.modelscope.cn/models/o")["error"], "not_model_page")

    def test_civitai_model_version_and_download_links(self):
        self.assertEqual(parse_link("https://civitai.com/models/123/cool-style")["model_id"], 123)
        link = parse_link("https://civitai.red/models/123?modelVersionId=456")
        self.assertEqual((link["model_id"], link["version_id"], link["page"]), (123, 456, "https://civitai.com/models/123?modelVersionId=456"))
        self.assertEqual(parse_link("https://civitai.com/api/download/models/456")["version_id"], 456)
        self.assertEqual(parse_link("https://civitai.com/api/v1/model-versions/456")["version_id"], 456)
        self.assertEqual(parse_link("https://civitai.com/user/someone")["error"], "not_model_page")

    def test_other_links_are_kept_only_and_non_links_refused(self):
        self.assertEqual(parse_link("https://huggingface.co/a/b"), {"site": "web", "page": "https://huggingface.co/a/b"})
        for bad in ("", "ftp://modelscope.cn/models/a/b", "javascript:alert(1)", "https://user:pw@civitai.com/models/1",
                    "https://civitai.com/models/1 x", "https://localhost/x", "https://civitai.com:abc/models/1", "x" * 3000):
            self.assertIsNone(parse_link(bad), bad)


class GuardTests(unittest.TestCase):
    def test_only_fixed_sites_over_https_on_the_usual_port(self):
        self.assertTrue(link_guard.allowed("https://www.modelscope.cn/api/v1/models/a/b", "api"))
        self.assertTrue(link_guard.allowed("https://image.civitai.com/x/1.jpeg", "picture"))
        self.assertTrue(link_guard.allowed("https://resources.modelscope.cn/cover-images/a.png", "picture"))
        for url, kind in (("http://civitai.com/api/v1/models/1", "api"), ("https://evil.com/api", "api"),
                          ("https://image.civitai.com/x", "api"), ("https://civitai.com.evil.com/x.png", "picture"),
                          ("https://127.0.0.1/x.png", "picture"), ("https://[::1]/x.png", "picture"),
                          ("https://civitai.com:8443/api/v1/models/1", "api"), ("https://a@civitai.com/x", "api"),
                          ("file:///etc/passwd", "picture"), ("https://modelscope.cn.local/x.png", "picture")):
            self.assertFalse(link_guard.allowed(url, kind), url)

    def test_addresses_in_this_computer_or_the_local_network_are_refused(self):
        for address in ("127.0.0.1", "10.0.0.8", "192.168.1.5", "172.16.3.4", "169.254.169.254", "::1", "fd00::1", "0.0.0.0"):
            family = socket.AF_INET6 if ":" in address else socket.AF_INET
            with mock.patch.object(link_guard.socket, "getaddrinfo", return_value=[(family, 1, 6, "", (address, 443))]):
                with self.assertRaises(link_guard.Refused, msg=address):
                    link_guard.check_address("civitai.com")
        with mock.patch.object(link_guard.socket, "getaddrinfo", return_value=[(socket.AF_INET, 1, 6, "", ("198.18.0.7", 443))]):
            link_guard.check_address("civitai.com")  # a proxy app's fake IP
        with mock.patch.object(link_guard.socket, "getaddrinfo", side_effect=socket.gaierror("no")), \
                mock.patch.object(link_guard, "configured", return_value=""):
            with self.assertRaises(link_guard.Unreachable):
                link_guard.check_address("civitai.com")
        with mock.patch.object(link_guard.socket, "getaddrinfo", side_effect=socket.gaierror("no")), \
                mock.patch.object(link_guard, "configured", return_value="http://127.0.0.1:7890"):
            link_guard.check_address("civitai.com")  # the proxy resolves it

    def test_a_redirect_off_the_sites_is_refused(self):
        handler = link_guard._Redirects("api")
        with self.assertRaises(link_guard.Refused):
            handler.redirect_request(None, None, 302, "Found", {}, "http://169.254.169.254/latest")
        with mock.patch.object(link_guard.socket, "getaddrinfo", return_value=[(socket.AF_INET, 1, 6, "", ("10.1.1.1", 443))]):
            with self.assertRaises(link_guard.Refused):
                handler.redirect_request(None, None, 302, "Found", {}, "https://modelscope.cn/elsewhere")

    def test_answers_have_a_size_limit_and_failures_say_why(self):
        url = "https://civitai.com/api/v1/models/1"
        with mock.patch.object(link_guard.socket, "getaddrinfo", return_value=PUBLIC):
            with mock.patch.object(link_guard, "urlopen", return_value=Response(b"{}", url, length=link_guard.MAX_JSON + 1)):
                with self.assertRaises(link_guard.Unreachable) as caught:
                    link_guard.get_json(url)
                self.assertEqual(caught.exception.args[0], "too_big")
            with mock.patch.object(link_guard, "urlopen", return_value=Response(b"x" * 50, url)):
                with self.assertRaises(link_guard.Unreachable):
                    link_guard.get(url, "api", limit=10)
            with mock.patch.object(link_guard, "urlopen", side_effect=urllib.error.HTTPError(url, 404, "nf", {}, None)):
                with self.assertRaises(link_guard.Missing):
                    link_guard.get_json(url)
            with mock.patch.object(link_guard, "urlopen", side_effect=urllib.error.URLError(socket.timeout("t"))):
                with self.assertRaises(link_guard.Unreachable) as caught:
                    link_guard.get_json(url)
                self.assertEqual(caught.exception.args[0], "timeout")
            with mock.patch.object(link_guard, "urlopen", return_value=Response(b"[1]", url)):
                with self.assertRaises(link_guard.Unreachable):
                    link_guard.get_json(url)
            with mock.patch.object(link_guard, "urlopen", return_value=Response(b"{}", "https://evil.com/")):
                with self.assertRaises(link_guard.Refused):
                    link_guard.get_json(url)
        with self.assertRaises(link_guard.Refused):
            link_guard.get_json("https://127.0.0.1/api")

    def test_a_picture_counts_by_its_first_bytes(self):
        self.assertEqual(link_guard.picture_type(PNG), ".png")
        self.assertEqual(link_guard.picture_type(b"\xff\xd8\xff\xe0rest"), ".jpg")
        self.assertEqual(link_guard.picture_type(b"RIFF\0\0\0\0WEBPVP8 "), ".webp")
        self.assertEqual(link_guard.picture_type(b"<html><script>"), "")
        url = "https://resources.modelscope.cn/cover-images/a.png"
        with mock.patch.object(link_guard.socket, "getaddrinfo", return_value=PUBLIC):
            with mock.patch.object(link_guard, "urlopen", return_value=Response(PNG, url, "application/octet-stream")):
                self.assertEqual(link_guard.get_picture(url), (PNG, ".png"))
            with mock.patch.object(link_guard, "urlopen", return_value=Response(b"<svg onload=x>", url, "image/svg+xml")):
                with self.assertRaises(link_guard.Unreachable):
                    link_guard.get_picture(url)


class TextTests(unittest.TestCase):
    def test_markdown_becomes_escaped_html_with_only_safe_tags(self):
        html = link_text.html_of("# Title\n\nHello <script>x</script> **bold**\n\n- [a](https://x.cn/?a=1&b=\"2\")\n- [b](javascript:alert(1))")
        self.assertIn("<h4>Title</h4>", html)
        self.assertIn("&lt;script&gt;", html)
        self.assertNotIn("<script", html)
        self.assertIn("<strong>bold</strong>", html)
        self.assertIn('<a href="https://x.cn/?a=1&amp;b=&quot;2&quot;">a</a>', html)
        self.assertNotIn('href="javascript', html)

    def test_the_weight_line(self):
        self.assertEqual(link_text.weight_hint("简介\n推荐权重 0.8，步数 30"), "推荐权重 0.8，步数 30")
        self.assertEqual(link_text.weight_hint(link_text.plain_of("<p>Use <b>weight</b> 0.6-0.8</p>")), "Use weight 0.6-0.8")
        self.assertEqual(link_text.weight_hint("weight of the bag is heavy", "步数 30"), "")


class ModelScopeTests(unittest.TestCase):
    LINK = parse_link("https://www.modelscope.cn/models/o/n/summary")

    def test_what_the_page_says(self):
        found = link_modelscope.read_record(modelscope_record(), self.LINK)
        self.assertEqual((found["site"], found["name"], found["kind"]), ("modelscope", "3D 风格 LoRA", "LoRA"))
        self.assertEqual(found["hint"], "推荐权重 0.8，步数 30。<script>alert(1)</script>")
        self.assertNotIn("<script", found["description"])
        self.assertIn("<pre><code>print(&#x27;&lt;b&gt;&#x27;)</code></pre>", found["description"])
        first, second = found["versions"]
        self.assertEqual((first["key"], first["name"], first["base"], first["trigger"]), ("2", "st2000", "Qwen 2.1", ["3D"]))
        self.assertEqual(first["images"], ["https://resources.modelscope.cn/cover-images/b.png"])  # other sites and http left out
        self.assertEqual([item["sha256"] for item in first["files"]], [SHA_B])  # the file holding its name
        self.assertEqual(second["images"], ["https://www.modelscope.cn/models/o/n/resolve/master/_cover_images_/cover.png"])

    def test_a_page_without_versions_or_words(self):
        record = modelscope_record(MuseInfo=None, TriggerWords=None, ChineseName="", ModelInfos={}, SubVisionFoundation="FLUX1_DEV",
                                   CoverImages=["https://resources.modelscope.cn/c.webp"])
        found = link_modelscope.read_record(record, self.LINK, files=[])
        self.assertEqual(found["name"], "Qwen-Image-3D-lora")
        self.assertEqual(found["versions"], [{"key": "page", "name": "", "base": "Flux.1 D", "trigger": [],
                                              "images": ["https://resources.modelscope.cn/c.webp"], "files": []}])
        self.assertEqual(link_modelscope.base_name("SOMETHING_NEW", "Something New 1"), "Something New 1")

    def test_fetch_tries_the_other_site_and_reads_the_files_list(self):
        asked = []

        def answer(url, headers=None):
            asked.append(url)
            if "modelscope.cn/api/v1/models/o/n" in url and "repo" not in url:
                raise link_guard.Missing(404)
            if url.endswith("/repo/files?Revision=master"):
                return {"Data": {"Files": [{"Name": "x.safetensors", "Type": "blob", "Sha256": SHA_A.upper(), "Size": 5},
                                           {"Name": "README.md", "Type": "blob", "Sha256": SHA_B}]}}
            return {"Code": 200, "Data": modelscope_record(ModelInfos={})}

        with mock.patch.object(link_guard, "get_json", side_effect=answer):
            found = link_modelscope.fetch(self.LINK)
        self.assertEqual(asked[:2], ["https://www.modelscope.cn/api/v1/models/o/n", "https://www.modelscope.ai/api/v1/models/o/n"])
        self.assertEqual(found["versions"][0]["files"], [{"name": "x.safetensors", "sha256": SHA_A, "size": 5}])
        with mock.patch.object(link_guard, "get_json", side_effect=link_guard.Missing(404)):
            with self.assertRaises(link_guard.Missing):
                link_modelscope.fetch(self.LINK)


class CivitaiTests(unittest.TestCase):
    def test_a_model_link_reads_every_version(self):
        with mock.patch.object(link_civitai, "ask", return_value=civitai_model()) as ask:
            found = link_civitai.fetch(parse_link("https://civitai.com/models/77"))
        ask.assert_called_once_with("/api/v1/models/77")
        self.assertEqual((found["name"], found["kind"], found["page"], found["version_key"]), ("Glow", "LORA", "https://civitai.com/models/77", ""))
        self.assertEqual(found["hint"], "Use weight 0.6-0.8")
        v2 = found["versions"][0]
        self.assertEqual((v2["key"], v2["base"], v2["trigger"]), ("9", "Illustrious", ["glowstyle"]))
        self.assertEqual(v2["images"], ["https://image.civitai.com/a/b/width=450/1.jpeg", "https://image.civitai.com/a/b/2.mp4"])
        self.assertEqual(v2["files"], [{"name": "glow_v2.safetensors", "sha256": SHA_B, "size": 1024}])
        record = found["records"]["9"]
        self.assertEqual((record["modelId"], record["model"]["name"], record["description"]), (77, "Glow", "<p>Use weight 0.6-0.8</p>"))

    def test_a_version_link_names_its_version(self):
        version = {**civitai_model()["modelVersions"][1], "modelId": 77, "model": {"name": "Glow"}}
        answers = {"/api/v1/model-versions/8": version, "/api/v1/models/77": civitai_model()}
        with mock.patch.object(link_civitai, "ask", side_effect=answers.__getitem__):
            found = link_civitai.fetch(parse_link("https://civitai.com/models/77?modelVersionId=8"))
        self.assertEqual((found["version_key"], len(found["versions"])), ("8", 2))

        def gone(path):
            if path.startswith("/api/v1/models/"):
                raise link_guard.Missing(404)
            return version

        with mock.patch.object(link_civitai, "ask", side_effect=gone):
            found = link_civitai.fetch(parse_link("https://civitai.com/api/download/models/8"))
        self.assertEqual(([item["key"] for item in found["versions"]], found["page"]), (["8"], "https://civitai.com/models/77"))

    def test_civitai_is_asked_on_its_other_address_when_the_first_does_not_answer(self):
        asked = []

        def answer(url, headers):
            asked.append(url)
            if url.startswith("https://civitai.com/"):
                raise link_guard.Unreachable("timeout")
            return {"id": 1}

        with mock.patch.object(link_civitai, "api_hosts", return_value=["civitai.com", "civitai.red"]), \
                mock.patch.object(link_civitai, "answered") as answered, \
                mock.patch.object(link_guard, "get_json", side_effect=answer):
            self.assertEqual(link_civitai.ask("/api/v1/models/1"), {"id": 1})
        answered.assert_called_once_with("civitai.red")
        self.assertEqual(len(asked), 2)


if __name__ == "__main__":
    unittest.main()
