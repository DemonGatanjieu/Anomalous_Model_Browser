"""Civitai answers its API on civitai.com and civitai.red; some networks reach only the second."""
import io
import sys
import unittest
import urllib.error
import urllib.parse
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

import civitai_client
from api import download_sources


class _Answer(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _network(asked, blocked=("civitai.com",), body=b'{"id": 7}'):
    """An urlopen where the `blocked` hosts time out and the others answer `body`."""
    def opened(request, timeout):
        host = urllib.parse.urlsplit(request.full_url).hostname
        asked.append(host)
        if host in blocked:
            raise urllib.error.URLError(TimeoutError("timed out"))
        return _Answer(body)
    return opened


class MediaTests(unittest.TestCase):
    def test_a_picture_that_would_not_download_says_why(self):
        def missing(request, timeout):
            raise urllib.error.HTTPError(request.full_url, 404, "Not Found", {}, None)
        with mock.patch.object(civitai_client, "urlopen", side_effect=missing), \
                mock.patch.object(civitai_client.time, "sleep"):
            with self.assertRaises(civitai_client.MediaUnreachable) as caught:
                civitai_client.download_media("https://image.civitai.com/a/b/orig", "unused", max_retries=2)
        self.assertEqual(caught.exception.args[0], "http:404")

    def test_media_download_never_sends_civitai_api_key(self):
        import tempfile
        seen = []

        class _ImageAnswer(_Answer):
            headers = {"Content-Type": "image/png"}

        def opened(request, timeout):
            seen.append(request)
            return _ImageAnswer(b"\x89PNG\r\n\x1a\nfake")

        with tempfile.TemporaryDirectory() as tmp:
            target = str(Path(tmp) / "cover")
            with mock.patch.object(civitai_client, "CIVITAI_API_KEY", "secret-token"), \
                    mock.patch.object(civitai_client, "urlopen", side_effect=opened):
                saved = civitai_client.download_media(
                    "https://image.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/abc/original=true/1.jpeg", target, max_retries=1
                )
            self.assertTrue(saved.endswith(".png"))
            self.assertEqual(len(seen), 1)
            self.assertIsNone(seen[0].get_header("Authorization"))
            self.assertNotIn("Authorization", seen[0].unredirected_hdrs)

    def test_api_request_sends_api_key_as_unredirected_header(self):
        with mock.patch.object(civitai_client, "CIVITAI_API_KEY", "secret-token"):
            req = civitai_client._api_request("https://civitai.com/api/v1/models/1")
        self.assertEqual(req.get_header("Authorization"), "Bearer secret-token")
        self.assertIn("Authorization", req.unredirected_hdrs)
        self.assertNotIn("Authorization", req.headers)


class CivitaiHostsTests(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.object(civitai_client, "_answered", ["civitai.com"])
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_one_page_lookup_returns_description_and_tags_for_that_model(self):
        asked = []
        page = b'{"id":7,"description":"Intro","tags":["style"],"modelVersions":[]}'
        with mock.patch.object(civitai_client, "urlopen", side_effect=_network(asked, (), page)):
            self.assertEqual(civitai_client.fetch_model_page(7), {"description": "Intro", "tags": ["style"]})
            self.assertEqual(asked, ["civitai.com"])
            self.assertEqual(civitai_client.fetch_model_page(8), {})

    def test_a_page_civitai_no_longer_has_is_told_from_one_not_reached(self):
        def answer(code, body):
            return lambda request, timeout: (_ for _ in ()).throw(
                urllib.error.HTTPError(request.full_url, code, "x", {}, io.BytesIO(body)))
        with mock.patch.object(civitai_client, "urlopen", side_effect=answer(404, b'{"error":"No model with id 7"}')):
            self.assertIsNone(civitai_client.ask_model_page(7))
            self.assertEqual(civitai_client.fetch_model_page(7), {})  # a scan goes on without it
        # A 404 page of something on the way, or Civitai's own trouble, says nothing about the model.
        for code, body in ((404, b"<html>Not found</html>"), (503, b'{"error":"busy"}')):
            with mock.patch.object(civitai_client, "urlopen", side_effect=answer(code, body)):
                with self.assertRaises(civitai_client.CivitaiUnreachable) as caught:
                    civitai_client.ask_model_page(7)
                self.assertEqual(caught.exception.args[0], f"http:{code}")

    def test_the_page_is_asked_at_the_other_address_when_the_first_is_silent(self):
        asked = []
        page = b'{"id":7,"tags":["style"]}'
        with mock.patch.object(civitai_client, "urlopen", side_effect=_network(asked, ("civitai.com",), page)):
            self.assertEqual(civitai_client.ask_model_page(7), {"tags": ["style"]})
        self.assertEqual(asked, ["civitai.com", "civitai.red"])
        with mock.patch.object(civitai_client, "urlopen", side_effect=_network(asked, ("civitai.com", "civitai.red"))):
            with self.assertRaises(civitai_client.CivitaiUnreachable) as caught:
                civitai_client.ask_model_page(7)
        self.assertEqual(caught.exception.args[0], "timeout")

    def test_the_scan_asks_civitai_red_when_civitai_com_does_not_answer(self):
        asked = []
        with mock.patch.object(civitai_client, "urlopen", side_effect=_network(asked)):
            self.assertEqual(civitai_client.fetch_civitai_info("ab" * 32), {"id": 7})
            self.assertEqual(civitai_client.fetch_civitai_info("cd" * 32), {"id": 7})
        self.assertEqual(asked, ["civitai.com", "civitai.red", "civitai.red"])  # then the one that answered first

    def test_an_answer_from_civitai_com_is_not_asked_again_elsewhere(self):
        asked = []
        missing = urllib.error.HTTPError("https://civitai.com/x", 404, "x", {}, io.BytesIO(b""))
        def opened(request, timeout):
            asked.append(urllib.parse.urlsplit(request.full_url).hostname)
            raise missing
        with mock.patch.object(civitai_client, "urlopen", side_effect=opened):
            self.assertIsNone(civitai_client.fetch_civitai_info("ab" * 32))
        self.assertEqual(asked, ["civitai.com"])

    def test_neither_answering_is_unreachable(self):
        asked = []
        with mock.patch.object(civitai_client, "urlopen", side_effect=_network(asked, ("civitai.com", "civitai.red"))), \
                mock.patch.object(civitai_client.time, "sleep"):
            with self.assertRaises(civitai_client.CivitaiUnreachable) as raised:
                civitai_client.fetch_civitai_info("ab" * 32, max_retries=2)
        self.assertEqual(raised.exception.args[0], "timeout")
        self.assertEqual(asked, ["civitai.com", "civitai.red"] * 2)

    def test_import_and_model_check_ask_civitai_red_too(self):
        asked = []
        with mock.patch.object(download_sources, "urlopen", side_effect=_network(asked, body=b'{"files": []}')):
            self.assertIsNone(download_sources.civitai_by_hash("ab" * 32))  # answered, no such file
        self.assertEqual(asked, ["civitai.com", "civitai.red"])
        self.assertEqual(civitai_client.api_hosts()[0], "civitai.red")
        with mock.patch.object(download_sources, "urlopen", side_effect=_network([], ("civitai.com", "civitai.red"))):
            with self.assertRaises(download_sources.SourceUnreachable):
                download_sources.civitai_by_hash("ab" * 32)


if __name__ == "__main__":
    unittest.main()
