import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]
from api import evolution_engine, kept_images, materials, notebooks

IMAGE = {"type": "output", "filename": "a.png", "subfolder": "day"}


class KeptImagesTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        self.addCleanup(kept_images.forget_full_response)
        self.output = root / "output"
        (self.output / "day").mkdir(parents=True)
        self.recipes = root / "recipes"
        self.recipes.mkdir()
        self.materials = root / "materials"
        self.materials.mkdir()
        self.notebooks = root / "notebooks"
        self.notebooks.mkdir()
        (self.notebooks / ".legacy_imported.json").write_text("{}", encoding="utf-8")
        for target, name, value in (
            (materials.folder_paths, "get_output_directory", lambda: str(self.output)),
            (materials, "get_materials_dir", lambda: str(self.materials)),
            (kept_images, "get_materials_dir", lambda: str(self.materials)),
            (kept_images, "get_recipes_dir", lambda: str(self.recipes)),
            (notebooks, "get_notebooks_dir", lambda: str(self.notebooks)),
            (kept_images, "get_notebooks_dir", lambda: str(self.notebooks)),
        ):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    async def _post(self, handler, payload):
        async def body():
            return payload
        response = await handler(SimpleNamespace(json=body))
        return response.status, json.loads(response.text)

    async def _kept(self):
        response = await kept_images.api_kept_images(SimpleNamespace(query={}))
        return json.loads(response.text)["images"]

    async def test_keep_combo_claims_name_and_rename_preserves_latest_values(self):
        from concurrent.futures import ThreadPoolExecutor
        data = {"source_image": IMAGE, "values": [0, -0.4, False]}
        (self.notebooks / "Cloud.json").write_bytes(b'{"name":"Original"}')
        with mock.patch.object(evolution_engine, "ENGINE", self.notebooks / "missing"), ThreadPoolExecutor(4) as pool:
            saves = list(pool.map(lambda _: notebooks._keep_combo(data, "Cloud"), range(4)))
            self.assertEqual(sum(not x["existed"] for x in saves), 1)
            self.assertEqual({x["filename"] for x in saves}, {"Cloud 2.json"})
            self.assertEqual((self.notebooks / "Cloud.json").read_bytes(), b'{"name":"Original"}')
            filename = saves[0]["filename"]
            notebooks._save_notebook(filename, {**data, "values": [False, 0, -1]})
            notebooks._change_combo(filename, name="New")
            self.assertEqual(notebooks._get_note(filename)["data"]["values"], [False, 0, -1])
            self.assertEqual(notebooks.combo_for_image(IMAGE)["name"], "New")
        response = await notebooks.api_get_notebooks(SimpleNamespace(query={"filename": "../x.json"}))
        self.assertEqual(response.status, 400)

    async def test_combined_menu_validates_only_prompt_candidates(self):
        prompt = {"kind": "prompt_plan", "name": "Forest", "source": {"image": IMAGE}, "plan": {"parts": []}}
        (self.materials / "older.json").write_text(json.dumps(prompt), encoding="utf-8")
        (self.materials / "bad.json").write_text(json.dumps({**prompt, "plan": "bad"}), encoding="utf-8")
        result = {"recipe": None, "combo": None, "prompt_files": {"Ok": ["bad.json", "older.json"]}}
        with mock.patch.object(kept_images, "invoke", return_value=result) as worker, \
                mock.patch.object(kept_images, "index_db", return_value="cache"), \
                mock.patch.object(kept_images, "_list_materials", side_effect=AssertionError("full listing")):
            self.assertEqual(kept_images._indexed_images([IMAGE])[0]["prompt"], {"filename": "older.json", "name": "Forest"})
            self.assertEqual(worker.call_count, 1)
            self.assertEqual(worker.call_args.args[0]["op"], "kept_image")

    async def test_page_recovers_both_prompt_names_with_one_material_listing(self):
        second = {**IMAGE, "subfolder": "night"}
        for name, source in [("Day", IMAGE), ("Night", second)]:
            (self.materials / (name + ".json")).write_text(json.dumps({
                "kind": "prompt_plan", "name": name, "source": {"image": source}, "plan": {"parts": []}}))
        rows = [{"combo": None, "recipe": None, "prompt_files": {"Err": "unreadable index"}}] * 2
        with mock.patch.object(kept_images, "invoke", return_value={"rows": rows}) as worker, mock.patch.object(
                kept_images, "index_db", return_value="cache"), mock.patch.object(
                kept_images, "_list_materials", wraps=kept_images._list_materials) as read:
            with self.assertLogs(kept_images.__name__, level="WARNING"):
                result = kept_images._indexed_images([second, IMAGE])
            self.assertEqual([r["prompt"]["name"] for r in result], ["Night", "Day"])
            read.assert_called_once()
            self.assertEqual(worker.call_args.args[0]["op"], "kept_page")
            self.assertEqual(worker.call_count, 1)

    async def test_corrupt_combo_does_not_hide_kept_items(self):
        (self.notebooks / "good.json").write_text(json.dumps({"name": "Good", "source_image": IMAGE}))
        broken = self.notebooks / "broken.json"
        broken.write_bytes(b"{")
        with mock.patch.object(evolution_engine, "ENGINE", self.notebooks / "no-engine"):
            for query in ({}, IMAGE, {**IMAGE, "kind": "combo"}):
                with self.assertLogs(notebooks.__name__, level="WARNING"):
                    response = await kept_images.api_kept_images(SimpleNamespace(query=query))
                self.assertEqual(response.status, 200)
                data = json.loads(response.text)
                self.assertEqual(data["images"][0]["combo"]["name"], "Good")
                self.assertNotIn("skipped_combos", data)  # the Combos page says it (GET /anomalous/notebooks)
            self.assertEqual(broken.read_bytes(), b"{")

    async def test_kept_all_matches_python_order_and_prompt_validation(self):
        if not evolution_engine.ENGINE.is_file():
            self.skipTest("local release worker not built")
        day = {"filename": "same.png", "subfolder": "day"}
        night = {**day, "subfolder": "night"}
        for folder, records in [
            (self.recipes, {"a": {"timestamp": 1, "source_image": day}, "z": {"timestamp": 2, "source_image": day}}),
            (self.notebooks, {"b": {"source_image": night}, "a": {"name": None, "source_image": night},
                              "legacy": {"name": 23, "source_image": {"filename": "old.png"}}}),
            (self.materials, {"ok": {"name": "Older", "timestamp": 1, "kind": "prompt_plan", "source": {"image": day}, "plan": {"parts": []}},
                              "invalid": {"timestamp": 2, "kind": "prompt_plan", "source": {"image": day}, "plan": "bad"}})
        ]:
            for name, value in records.items():
                (folder / (name + ".json")).write_text(json.dumps(value))
        expected = kept_images._python_kept_images(None, None)
        with mock.patch.object(kept_images, "_python_kept_images", side_effect=AssertionError("used fallback")):
            self.assertEqual(await self._kept(), expected)
        (self.materials / "broken.json").write_bytes(b"{")
        with self.assertLogs(kept_images.__name__, level="WARNING"):
            self.assertEqual(await self._kept(), expected)

    async def test_hot_full_response_tracks_each_store_and_preserves_wire_bytes(self):
        def write(path, value):
            path.write_text(json.dumps(value), encoding="utf-8")
        async def body():
            return (await kept_images.api_kept_images(SimpleNamespace(query={}))).body
        def expected():
            rows = kept_images._python_kept_images(None, None)
            return json.dumps({"status": "success", "images": rows}).encode()
        combo = self.notebooks / "a.json"
        recipe = self.recipes / "r.json"
        prompt = self.materials / "p.json"
        write(combo, {"name": "初夏", "source_image": IMAGE})
        canonical = expected()  # Warms the parsed notebooks before the first gallery request.
        with mock.patch.object(kept_images, "native_or", side_effect=AssertionError("unnecessary worker trip")):
            self.assertEqual(await body(), canonical)
            self.assertEqual(await body(), canonical)
        write(recipe, {"source_image": IMAGE, "name": "recipe"})
        write(prompt, {"kind": "prompt_plan", "name": "night", "source": {"image": IMAGE}, "plan": {"parts": []}})
        self.assertEqual(await body(), expected())
        with mock.patch.object(kept_images, "native_or", side_effect=AssertionError("mixed store cache miss")):
            self.assertEqual(await body(), expected())
        write(combo, {"name": "new combo", "source_image": IMAGE})
        self.assertEqual(await body(), expected())
        recipe.rename(self.recipes / "renamed.json")
        self.assertEqual(await body(), expected())
        prompt.unlink()
        self.assertEqual(await body(), expected())

    async def test_atomic_replace_external_add_and_in_place_edit_invalidate_keeps(self):
        from api.path_utils import atomic_write_json
        path = self.notebooks / "edit.json"
        def data(name):
            return {"name": name, "source_image": IMAGE}
        atomic_write_json(path, data("old"))
        self.assertEqual((await self._kept())[0]["combo"]["name"], "old")
        if kept_images._changes.handles:
            with mock.patch.object(kept_images, "_manifest", side_effect=AssertionError("unchanged store scanned")):
                self.assertEqual((await self._kept())[0]["combo"]["name"], "old")
        atomic_write_json(path, data("two"))
        self.assertEqual((await self._kept())[0]["combo"]["name"], "two")
        path.write_text(json.dumps(data("new")))
        self.assertEqual((await self._kept())[0]["combo"]["name"], "new")
        if kept_images._changes.handles:
            import os
            stamp = path.stat()
            path.write_text(json.dumps(data("yet")))
            os.utime(path, ns=(stamp.st_atime_ns, stamp.st_mtime_ns))
            self.assertEqual((await self._kept())[0]["combo"]["name"], "yet")
        path.unlink()
        self.assertEqual(await self._kept(), [])
        (self.recipes / "new.json").write_text(json.dumps(data("added")))
        self.assertEqual((await self._kept())[0]["recipe"]["name"], "added")

    async def test_nothing_kept(self):
        self.assertEqual(await self._kept(), [])

    async def test_prompt_plan_remembers_its_image(self):
        plan = {"version": 2, "positive": "1girl", "negative": "lowres", "parts": [
            {"name": "x", "category": "subject", "role": "positive", "positive": "1girl", "negative": "", "enabled": True}]}
        status, saved = await self._post(materials.api_save_prompt_plan, {"name": "From a", "plan": plan, "source_image": IMAGE})
        self.assertEqual(status, 200)
        self.assertEqual(await self._kept(), [{"subfolder": "day", "filename": "a.png", "recipe": None, "combo": None,
                                                "prompt": {"filename": saved["filename"], "name": "From a"}}])
        # The same prompts again come back as the one saved, not a copy.
        status, again = await self._post(materials.api_save_prompt_plan, {"name": "Again", "plan": plan, "source_image": IMAGE})
        self.assertEqual((status, again["status"], again["filename"]), (409, "duplicate", saved["filename"]))

    async def test_prompt_plan_rejects_an_image_outside_output(self):
        plan = {"version": 2, "positive": "1girl", "negative": "", "parts": []}
        for image in ({"type": "input", "filename": "a.png"}, {"type": "output", "filename": "../a.png"},
                      {"type": "output", "filename": "a.png", "subfolder": "../.."}):
            status, _ = await self._post(materials.api_save_prompt_plan, {"name": "x", "plan": plan, "source_image": image})
            self.assertEqual(status, 400, image)

    async def test_combo_and_recipe_are_listed_by_their_image(self):
        status, _ = await self._post(notebooks.api_save_notebook, {
            "filename": "Combo a.json", "data": {"name": "Combo a", "mainModel": None, "loras": [], "source_image": IMAGE}})
        self.assertEqual(status, 200)
        (self.recipes / "recipe_1.json").write_text(json.dumps({
            "name": "Recipe a", "workflow": {"nodes": [], "links": []}, "source_image": IMAGE}), encoding="utf-8")
        (self.recipes / "recipe_2.json").write_text(json.dumps({
            "name": "Other", "workflow": {"nodes": [], "links": []}}), encoding="utf-8")
        images = await self._kept()
        self.assertEqual(len(images), 1)
        self.assertEqual(images[0]["combo"], {"filename": "Combo a.json", "name": "Combo a"})
        self.assertEqual(images[0]["recipe"]["filename"], "recipe_1.json")
        self.assertIsNone(images[0]["prompt"])


if __name__ == "__main__":
    unittest.main()
