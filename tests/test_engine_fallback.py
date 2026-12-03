"""Exercise the released entry points with missing and legacy workers."""
from contextlib import ExitStack
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

from PIL import Image, PngImagePlugin

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import evolution_engine as engine, kept_images, mcp_look, mcp_tools, model_history, notebooks, output_models, recipe_store


class FallbackTests(unittest.IsolatedAsyncioTestCase):
    async def test_missing_and_legacy_protocols_use_all_python_paths(self):
        for name in ("missing", "legacy", "wrong", "unknown-field"):
            with self.subTest(engine=name), tempfile.TemporaryDirectory() as directory, ExitStack() as patches:
                root = Path(directory).resolve()
                output, library, notes, recipes, materials = (root / x for x in ("output", "lib", "notes", "recipes", "materials"))
                for path in (output, library, notes, recipes, materials):
                    path.mkdir()
                worker = root / "amb-engine.exe"
                if name != "missing":
                    worker.touch()
                source = {"type": "output", "filename": "a.png", "subfolder": ""}
                provenance = PngImagePlugin.PngInfo()
                provenance.add_itxt("prompt", json.dumps({
                    "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "小屋.gguf"}}
                }, ensure_ascii=False), zip=True)
                Image.new("RGB", (120, 80), "red").save(output / "a.png", pnginfo=provenance)
                Image.new("RGB", (120, 80), "blue").save(output / "b.png")
                (output / "broken.png").write_bytes(b"broken")
                (library / "小屋.gguf").write_bytes(b"fixture")
                (notes / "combo.json").write_text(json.dumps({
                    "name": "Forest", "source_image": source, "kind": "nodes",
                    "structure": {"slots": [], "nodes": [
                        {"key": "a", "type": "CheckpointLoaderSimple", "widgets": [["ckpt_name", "小屋.gguf"]]},
                        {"key": "b", "type": "LoraLoader", "widgets": [
                            ["lora_name", "detail.safetensors"], ["strength_model", -0.75], ["strength_clip", 0.125]]}
                    ]},
                }), encoding="utf-8")
                (recipes / "recipe.json").write_text(json.dumps({
                    "name": "My Recipe", "timestamp": 1, "source_image": source,
                }), encoding="utf-8")
                (recipes / "malformed.json").write_text(json.dumps({"name": "bad date", "timestamp": ["x"]}),
                                                         encoding="utf-8")
                (materials / "plan.json").write_text(json.dumps({
                    "name": "Words", "kind": "prompt_plan", "source": {"image": source}, "plan": {"parts": []},
                }), encoding="utf-8")

                def legacy(path, payload, timeout):
                    self.assertEqual((path, payload, timeout), (worker, {"op": "health"}, 5))
                    if name == "unknown-field":
                        raise RuntimeError("unknown field jobs")
                    return {"protocol": 1} if name == "legacy" else {"protocol_version": 999}

                for owner, attribute, value in [
                    (engine, "ENGINE", worker), (engine.folder_paths, "get_user_directory", lambda: str(root / "user")),
                    (engine.folder_paths, "get_output_directory", lambda: str(output)),
                    (engine.folder_paths, "folder_names_and_paths", {"checkpoints": True}),
                    (engine.folder_paths, "get_folder_paths", lambda _: [str(library)]),
                    (notebooks, "get_notebooks_dir", lambda: str(notes)),
                    (kept_images, "get_notebooks_dir", lambda: str(notes)),
                    (kept_images, "get_recipes_dir", lambda: str(recipes)),
                    (kept_images, "get_materials_dir", lambda: str(materials)),
                ]:
                    patches.enter_context(patch.object(owner, attribute, value))
                engine._probe.cache_clear()
                runner = patches.enter_context(patch.object(engine, "_invoke", side_effect=legacy))

                health = await self.response(engine.api_health, SimpleNamespace())
                self.assertFalse(health["available"])
                self.assertEqual(health["modes"], [])
                reasons = {"missing": "missing", "legacy": "protocol_mismatch", "wrong": "protocol_mismatch",
                           "unknown-field": "probe_failed"}
                self.assertEqual(health["reason"], reasons[name])
                self.assertEqual(health["expected_protocol_version"], engine.EXPECTED_PROTOCOL_VERSION)
                page = await self.response(model_history.api_get_model_images,
                                           SimpleNamespace(query={"model_name": "小屋.gguf", "limit": "1"}))
                self.assertEqual((page["total"], page["skipped"]), (1, 1))
                self.assertEqual(page["images"][0]["url"], "/view?filename=a.png&type=output&subfolder=")
                self.assertEqual(len(page["bounds"]), 2)
                refs = {"refs": [{"name": "小屋.gguf", "category": "checkpoint"}]}
                hits = await self.response(output_models.api_candidates, SimpleNamespace(json=AsyncMock(return_value=refs)))
                self.assertEqual(hits["matches"][0]["candidates"][0]["rel"], "小屋.gguf")
                page = await self.response(notebooks.api_model_combos,
                                           SimpleNamespace(query={"type": "checkpoints", "rel": "小屋.gguf", "path_idx": "0"}))
                layer = page["matches"][0]["loras"][0]
                self.assertEqual((layer["model"], layer["clip"]), (-0.75, 0.125))
                self.assertEqual(notebooks.combo_for_image(source)["filename"], "combo.json")
                self.assertEqual(recipe_store.recipe_for_image(recipes, source)["filename"], "recipe.json")
                keeps = await self.response(kept_images.api_kept_images, SimpleNamespace(query=source))
                self.assertEqual({key: keeps["images"][0][key]["name"] for key in ("combo", "recipe", "prompt")},
                                 {"combo": "Forest", "recipe": "My Recipe", "prompt": "Words"})
                full = await self.response(kept_images.api_kept_images, SimpleNamespace(query={}))
                self.assertEqual(full, keeps)
                self.assertEqual(mcp_tools.list_combos("Forest", exact_name=True)["total_matches"], 1)
                result = mcp_tools.call_tool(mcp_look.LOOK_TOOLS, "zoom_image", {
                    "image": "a.png", "compare_with": ["b.png"], "grid": True, "size": 512,
                })
                self.assertFalse(result["isError"], result.get("structuredContent"))
                panels = result["structuredContent"]["panels"]
                self.assertEqual([panel["crop_px"] for panel in panels], [[0, 0, 120, 80]] * 2)
                self.assertEqual(sum(item["type"] == "image" for item in result["content"]), 1)
                self.assertEqual(runner.call_count, 0 if name == "missing" else 1)
                self.assertFalse((root / "user").exists())

    def test_worker_claiming_current_protocol_still_falls_back_on_unknown_field(self):
        with tempfile.TemporaryDirectory() as directory:
            worker = Path(directory) / "worker.exe"
            worker.touch()

            def worker_response(path, payload, timeout):
                if payload["op"] == "health":
                    return {"protocol_version": engine.EXPECTED_PROTOCOL_VERSION}
                raise RuntimeError("unknown field jobs")

            with patch.object(engine, "ENGINE", worker), patch.object(engine, "_invoke", side_effect=worker_response):
                self.assertEqual(engine.native_or(lambda: engine.invoke({"op": "model_images"}), lambda: "python"), "python")

    async def response(self, handler, request):
        response = await handler(request)
        self.assertEqual(response.status, 200, response.body)
        return json.loads(response.body)
