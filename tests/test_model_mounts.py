"""Directory edges must have the same meaning for a tree, a request and a scan."""
import asyncio
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace
from unittest import mock
from urllib.parse import parse_qsl, urlsplit

import folder_paths

import isolated_layout  # noqa: F401
import model_sidecars
import model_tree
import scraper
from api import (backup, link_fetch, media_routes, model_catalog, model_folder, model_guide,
                 model_import, model_media, model_placement, path_utils, resolution_index,
                 scan_choice, scan_report, scanner)
from test_extra_model_paths import call
from test_model_paths_linked import link_folder


class MountedFolders(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.root = self.home / "loras"
        self.root.mkdir()
        self.disk = Path(self.enterContext(tempfile.TemporaryDirectory(dir=os.getenv("AMB_TEST_SECOND_VOLUME"))))
        self.styles = self.disk / "styles"
        self.styles.mkdir()
        self.name = "Ink.SAFETENSORS"
        (self.styles / self.name).write_bytes(b"fixture")
        self.enterContext(mock.patch.object(folder_paths, "folder_names_and_paths",
                                            {"loras": ([str(self.root)], {".safetensors"})}))
        if not link_folder(self.root / "other", self.disk):
            self.skipTest("Directory links not available")
        self.private = self.home / "private"
        self.private.mkdir()
        (self.private / "secret.safetensors").write_bytes(b"secret")
        self.assertTrue(link_folder(self.disk / "escape", self.private))

    def test_parent_with_only_descendants(self):
        loc = dict(type="loras", path_idx=0, subfolder="/other")
        response = call(model_catalog.api_get_models, **loc)
        self.assertEqual(response.status, 200)
        self.assertEqual(json.loads(response.text)["models"], [])
        with mock.patch.object(model_folder, "_open_folder") as opened:
            response = asyncio.run(model_folder.api_open_model_folder(SimpleNamespace(json=mock.AsyncMock(return_value=loc))))
            self.assertEqual(response.status, 200)
            self.assertTrue(os.path.samefile(opened.call_args.args[0], self.disk))
        with mock.patch.object(scan_choice, "sidecar_target") as sidecar:
            self.assertEqual(scan_choice._set_scan_choice([dict(loc, files=[self.name])], "skip"), (0, [self.name]))
            sidecar.assert_not_called()
        (self.disk / "empty").mkdir()
        (self.disk / ".amb").mkdir()
        (self.disk / ".amb" / self.name).touch()
        self.assertTrue(link_folder(self.disk / "loop", self.root))
        self.assertEqual(set(model_catalog._folder_tree(str(self.root))), {"/", "/other", "/other/styles"})
        expected = ["other/styles/" + self.name]
        self.assertEqual([m["filename"] for m in resolution_index.candidates("loras", str(self.root), set())], expected)
        with mock.patch.object(backup, "_model_roots", return_value=[("loras", str(self.root))]):
            self.assertEqual([row[-1] for row in backup._models()], expected)
        (self.styles / self.name).unlink()
        self.assertEqual(set(model_catalog._folder_tree(str(self.root))), {"/"})
        for relative in ("/other", "/other/.amb", "/other/empty", "/other/escape", "/other/loop"):
            with self.assertRaises(ValueError, msg=relative):
                path_utils.resolve_folder_subdir("loras", 0, relative)

    def scan(self, subfolder, picked):
        """Run the exact scraper arguments offline, in-process with isolated_layout."""
        loc = dict(type="loras", path_idx=0, subfolder=subfolder)
        data = dict(offline_only=True, skip_media=True, skip_rename=True)
        if picked:
            data["targets"] = [dict(loc, files=[self.name])]
        request = SimpleNamespace(query=loc, json=mock.AsyncMock(return_value=data))
        route = scanner.api_scan_all if picked else scanner.api_scan_folder
        worker = SimpleNamespace(Thread=mock.Mock(), get_ident=scanner.threading.get_ident)

        def launch(cmd, **kwargs):
            with mock.patch("sys.argv", cmd[1:]):
                scraper.main()
            return SimpleNamespace(pid=0, wait=lambda: 0)

        with mock.patch.object(scanner, "PLUGIN_DIR", str(self.home)), \
                mock.patch.object(scanner, "threading", worker), \
                mock.patch.object(scanner, "child_env", return_value={}), \
                mock.patch.object(scanner.ScanJob, "finish"), \
                mock.patch.object(scanner, "subprocess") as process:
            process.Popen.side_effect = launch
            response = asyncio.run(route(request))
            self.assertEqual(json.loads(response.text)["status"], "ok")
            worker.Thread.call_args.kwargs["target"]()
            cmd = process.Popen.call_args.args[0]
        self.assertTrue((self.styles / "Ink.info").is_file())
        self.assertFalse((self.private / "secret.info").exists())
        (self.styles / "Ink.info").unlink()
        return cmd

    def test_scan_scopes(self):
        anime = self.root / "Anime"
        anime.mkdir()
        self.assertTrue(link_folder(anime / "External", self.disk))
        for picked in (False, True):
            with self.subTest(picked=picked):
                self.assertNotIn("--scoped", self.scan("/Anime", picked))
                self.assertIn("--scoped", self.scan("/other", picked))

    def test_model_routes_and_linked_sidecars(self):
        rel = "other/styles/" + self.name
        loc = dict(type="loras", subfolder="/other/styles", filename=self.name)
        self.assertTrue(os.path.samefile(link_fetch._model_path(loc), self.styles / self.name))
        self.assertEqual(call(model_guide.api_model_guide, **loc).status, 200)
        self.assertEqual(call(scan_report.api_scan_model, type="loras", rel=rel).status, 200)
        self.assertEqual(model_import.same_name("loras", self.name)[0]["rel"], rel)
        self.assertFalse(model_import.same_name("loras", "secret.safetensors"))
        with mock.patch.object(model_placement, "import_types", return_value=["loras"]):
            self.assertEqual([item["rel"] for item in model_placement.library()], [rel])
        self.assertTrue(link_folder(self.styles / ".amb", self.private))
        (self.private / "Ink.civitai_bak.png").touch()
        query = dict(loc, subfolder="/other/styles/.amb", filename="Ink.civitai_bak.png")
        self.assertEqual(call(media_routes.api_serve_image, **query).status, 400)
        self.assertFalse(model_sidecars.backups(str(self.styles / "Ink")))
        with self.assertRaises(ValueError):
            model_sidecars.make_hidden_dir(str(self.styles))

    def test_cover_ownership(self):
        loc = dict(type="loras", path_idx=0, subfolder="/other/styles", filename=self.name)
        upload = SimpleNamespace(filename="cover.PNG", file=io.BytesIO(b"fixture"))
        request = SimpleNamespace(post=mock.AsyncMock(return_value=dict(loc, image=upload)))
        self.assertEqual(json.loads(asyncio.run(model_media.api_upload_custom_cover(request)).text)["status"], "success")
        hidden = self.styles / ".amb"
        hidden.mkdir(exist_ok=True)
        (hidden / "Ink.civitai_bak.png").write_bytes(b"backup")
        covers = json.loads(call(model_media.api_model_covers, **loc).text)
        for url in [covers["civitai"], model_catalog._find_model_sync("other/styles/" + self.name, ["loras"])["preview_url"]]:
            query = dict(parse_qsl(urlsplit(url).query))
            self.assertEqual(call(media_routes.api_serve_image, **query).status, 200, url)
        for directory, name, allowed in [
            ("", "Ink.PREVIEW.WEBP", True), ("", "unrelated.png", False),
            ("/.amb", "Ink.preview.png", False), ("/.amb", "unrelated.civitai_bak.png", False),
        ]:
            (self.styles / directory.strip("/") / name).touch()
            query = dict(loc, subfolder=loc["subfolder"] + directory, filename=name)
            self.assertEqual(call(media_routes.api_serve_image, **query).status == 200, allowed, name)
        (self.private / "secret.png").touch()
        query = dict(loc, subfolder="/other/escape", filename="secret.png")
        self.assertEqual(call(media_routes.api_serve_image, **query).status, 400)


class ReparseDirectories(unittest.TestCase):
    def test_in_place_and_redirecting_tags(self):
        with tempfile.TemporaryDirectory() as home:
            root = Path(home) / "loras"
            child = root / "cloud"
            child.mkdir(parents=True)
            (child / "a.safetensors").touch()
            info = child.stat()
            original = os.lstat

            def lstat(path, *args, **kwargs):
                if Path(path) != child:
                    return original(path, *args, **kwargs)
                return SimpleNamespace(st_mode=info.st_mode, st_dev=info.st_dev, st_ino=info.st_ino,
                                       st_file_attributes=0x400, st_reparse_tag=tag)

            with mock.patch.object(os, "lstat", lstat):
                for tag in (0x9000001A, 0x9000301A, 0x80000013, 0x80000017):
                    self.assertEqual(model_tree.model_directory(str(root), "cloud"), (str(child), False))
                    self.assertEqual(scraper.count_scan_files(str(root), []), 1)
                tag = 0xA00000AB
                with self.assertRaises(ValueError):
                    model_tree.model_directory(str(root), "cloud")
                self.assertEqual(scraper.count_scan_files(str(root), []), 0)
                tag = 0x9000001A
                realpath = os.path.realpath

                def outside(path, **kwargs):
                    return home if Path(path) == child else realpath(path, **kwargs)

                with mock.patch.object(os.path, "realpath", outside), self.assertRaises(ValueError):
                    model_tree.model_directory(str(root), "cloud")
