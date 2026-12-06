"""Package data and ComfyUI registry/inventory are isolated; the canvas uses its real read route."""
import asyncio
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

PLUGIN = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLUGIN))
from api import mcp_canvas_edit, mcp_fill, mcp_tools, official_template_routes as routes, official_templates as templates, recipes
from api import template_dependencies as deps


def node(kind, widgets=None, **extra):
    return {"id": 1, "type": kind, "widgets_values": widgets or [], **extra}


class TemplateTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.discover = templates.package_root.__wrapped__
        self.patch(templates, "package_root", return_value=self.root)
        self.reg = {"CLIPLoader": type("Text", (), {}), "SaveImage": type("Save", (), {}),
                    "PaidNode": type("Paid", (), {"API_NODE": True})}
        registry = mock.patch.dict(sys.modules, {"nodes": types.SimpleNamespace(NODE_CLASS_MAPPINGS=self.reg)})
        registry.start()
        self.addCleanup(registry.stop)
        self.files = {"text_encoders":["encoder.safetensors"], "diffusion_models":[]}
        self.native_list = deps.folder_paths.get_filename_list
        self.inventory = self.patch(deps.folder_paths, "get_filename_list", side_effect=lambda k: self.files[k])
        self.items = []
        for i in range(7):
            self.template(f"pose-{i}", [node("CLIPLoader", ["encoder.safetensors"]), node("SaveImage")])
        self.template("flag-paid", [], openSource=False)
        self.template("mixed", [node("PaidNode")], openSource=True)
        self.template("missing-api", [node("KlingMotionControl")])
        self.template("nested", [node("subgraph"), node("Note"), node("Reroute"), node("Ignored", mode=4)])
        self.url = "https://huggingface.co/org/repo/resolve/main/model.safetensors"
        sub = {"id":"subgraph","nodes":[node("UNETLoader",["nested/model.safetensors"],properties={
            "models":[{"name":"model.safetensors","directory":"diffusion_models","url":self.url}]})]}
        (self.root/"nested.json").write_text(json.dumps({"nodes":[node("subgraph")],"definitions":{
            "subgraphs":[sub,{"id":"unused","nodes":[node("Ignored")]}]}}))
        self.index()

    def patch(self, obj, field, **kwargs):
        p = mock.patch.object(obj, field, **kwargs)
        value = p.start()
        self.addCleanup(p.stop)
        return value

    def template(self, name, nodes, **extra):
        (self.root/(name+".json")).write_text(json.dumps({"nodes":nodes}))
        self.items.append({"name":name, "title":"Pose "+name, "tags":["balance"],"models":["DanceModel"], **extra})

    def index(self):
        for lang in ("en","zh"):
            group = {"title":"Image Tools" if lang == "en" else "图像工具","templates":self.items if lang=="en" else
                     [{**x,"title":"姿势 "+x["name"],"description":"身体平衡","tags":["动作"]} for x in self.items]}
            file = "index.json" if lang=="en" else "index.zh.json"
            (self.root/file).write_text(json.dumps([group]),encoding="utf8")

    def test_search_pages_paid_and_localized_labels(self):
        for query in ("身体", "DanceModel", "balance", "动作", "POSE"):
            page = templates.listing(q=query, lang="zh", category="image-tools", limit=2, offset=5, only_runnable=True)
            self.assertEqual(page["total"], 7)
            self.assertEqual(page["categories"][0]["title"]["zh"],"图像工具")
            self.assertEqual([r["name"] for r in page["items"]],["pose-5","pose-6"])
            self.assertTrue(page["items"][0]["display_title"].startswith("姿势"))
        all_rows = templates.listing(hide_paid=False)["items"]
        self.assertEqual({r["name"] for r in all_rows if r["status"]=="paid_api"},{"flag-paid","mixed","missing-api"})
        self.assertEqual(templates.listing()["total"],8)

    def test_unreadable_graph_is_skipped_without_hiding_healthy_matches(self):
        self.template("broken", [None])
        self.index()
        result = templates.listing()
        self.assertEqual((result["skipped"], result["total"]), (1, 8))
        self.assertEqual(templates.counts()["official_templates"]["not_ready"], 1)
        async def detail():
            return await routes._read(templates.detail, "broken")
        self.assertEqual(asyncio.run(detail()).status, 400)

    def test_nested_dependencies_and_mtime_inventory_refresh(self):
        report = templates.detail("nested")
        self.assertEqual(report["status"],"missing_nodes")
        self.assertEqual(report["missing_nodes"],["UNETLoader"])
        self.assertEqual(report["missing_models"],[{"filename":"nested/model.safetensors","directory":"diffusion_models","url":self.url}])
        with mock.patch.object(deps,"inspect",wraps=deps.inspect) as parse:
            self.reg["UNETLoader"] = object
            self.assertEqual(templates.listing(q="nested")["items"][0]["status"],"missing_models")
            self.files["diffusion_models"] = ["other/model.safetensors"]
            self.assertEqual(templates.listing(q="nested")["items"][0]["status"],"missing_models")
            self.files["diffusion_models"] = ["nested/model.safetensors"]
            self.assertEqual(templates.listing(q="nested")["items"][0]["status"],"ready")
            self.assertEqual(parse.call_count,1)
            (self.root/"nested.json").write_text(json.dumps({"nodes":[node("Uninstalled")]}))
            self.assertEqual(templates.listing(q="nested")["items"][0]["status"],"missing_nodes")
            self.assertEqual(parse.call_count,2)

    def test_attribution_reads_only_cached_index_and_survives_a_damaged_catalog(self):
        from api import ai_tasks
        templates._index.cache_clear()
        with mock.patch.object(templates, "_json", wraps=templates._json) as read, \
                mock.patch.object(templates, "requirements", side_effect=AssertionError), \
                mock.patch.object(deps, "Environment", side_effect=AssertionError):
            for tool in ("open_workflow", "run_workflow"):
                args, name = mcp_fill.opening(" official:pose-0 ")
                self.assertEqual(args["name"], "Pose pose-0")
                self.assertEqual(ai_tasks.results_of(tool, {"workflow": " "+name}, {})[0]["name"], "pose-0")
            self.assertEqual([c.args[0].name for c in read.call_args_list], ["index.json", "index.zh.json"])
        (self.root / "index.json").write_text("[null]")
        self.assertEqual(ai_tasks.results_of("run_workflow", {"workflow": name}, {}), [])
        with self.assertRaises(mcp_tools.ToolError):
            mcp_fill.opening(name)

    def test_each_instance_resolves_its_own_published_model(self):
        original = "default.safetensors"
        loader = node("UNETLoader", [original], inputs=[{"name": "unet_name", "link": 17}],
                      properties={"models": [{"name": original, "url": self.url, "directory": "diffusion_models"}]})
        sub = {"id": "sub", "inputs": [{"name": "weight", "type": "COMBO", "linkIds": [17]}], "nodes": [loader]}
        graph = {"nodes": [node("sub", widgets_values_named={"weight": "first.safetensors"}),
                           node("sub", ["second.safetensors"])], "definitions": {"subgraphs": [sub]}}
        self.assertEqual(deps.inspect(graph).models,
                         {("diffusion_models", "first.safetensors"): "", ("diffusion_models", "second.safetensors"): ""})
        graph = {"nodes": [node("PrimitiveNode", ["sub/default.safetensors"], outputs=[{"links": [17]}]), loader]}
        self.assertEqual(deps.inspect(graph).models, {("diffusion_models", "sub/default.safetensors"): self.url})

    def test_installed_model_arrives_in_an_existing_subfolder(self):
        folder = self.root / "models" / "nested"
        folder.mkdir(parents=True)
        self.reg["UNETLoader"] = object
        self.inventory.side_effect = self.native_list
        roots = {"diffusion_models": ([str(folder.parent)], {".safetensors"})}
        with mock.patch.dict(deps.folder_paths.folder_names_and_paths, roots, clear=True), \
                mock.patch.dict(deps.folder_paths.filename_list_cache, {}, clear=True):
            self.assertEqual(templates.listing(q="nested")["items"][0]["status"], "missing_models")
            (folder / "model.safetensors").write_bytes(b"fixture")
            self.assertEqual(templates.listing(q="nested")["items"][0]["status"], "ready")

    def test_unavailable_invalid_thumbnail_and_read_only(self):
        with mock.patch.object(templates, "package_root", return_value=None):
            self.assertEqual(templates.listing(), {"available":False,"total":0,"items":[],"categories":[],"skipped":0})
        for invalid in ("../escape","C:/secret","bad\\path","","/root"):
            with self.assertRaises(ValueError):
                templates.thumbnail(invalid)
        (self.root/"pose-0-1.webp").write_bytes(b"preview")
        self.assertEqual(templates.thumbnail("pose-0").read_bytes(),b"preview")
        with self.assertRaises(FileNotFoundError):
            templates.workflow("unlisted")
        before = {f.name:f.stat().st_mtime_ns for f in self.root.iterdir()}
        templates.listing()
        templates.detail("nested")
        self.assertEqual(before,{f.name:f.stat().st_mtime_ns for f in self.root.iterdir()})

    def test_discovers_a_json_only_install_or_absent_packages(self):
        # Probe both package layouts independently from the fixture used by the HTTP tests.
        with mock.patch.object(templates, "_root", return_value=None):
            self.assertIsNone(self.discover())
        with mock.patch.object(templates, "_root", side_effect=lambda pkg: self.root if pkg.endswith("_json") else None):
            self.assertEqual(self.discover(), self.root)

    def test_list_workflows_scans_once_including_matches_beyond_the_first_hundred(self):
        for i in range(101):
            self.template(f"series-ready-{i}", [node("SaveImage")])
        for i in range(6):
            self.template(f"series-missing-{i}", [node("Absent")])
        self.template("series-paid", [], openSource=False)
        self.index()
        environment = deps.Environment
        for query in ("official:series", "series", ""):
            env = environment()
            with self.subTest(query=query), mock.patch.object(deps, "Environment", return_value=env) as make, \
                    mock.patch.object(env, "report", wraps=env.report) as reports, \
                    mock.patch.object(templates, "catalog", wraps=templates.catalog) as catalog, \
                    mock.patch.object(templates, "requirements", wraps=templates.requirements) as reads, \
                    mock.patch.object(mcp_tools, "_list_recipes", return_value=[]), \
                    mock.patch.object(mcp_tools, "plans", return_value={}), \
                    mock.patch.object(mcp_tools.example_workflows, "for_ai", return_value=[]), \
                    mock.patch.object(mcp_tools, "get_recipes_dir", return_value=str(self.root)):
                result = mcp_tools.list_workflows(query, limit=2)
                make.assert_called_once_with()
                catalog.assert_called_once_with()
                names = [c.args[0] for c in reads.call_args_list]
                self.assertEqual(len(names), len(set(names)))
                self.assertEqual(reports.call_count, len(names))
                if query:
                    self.assertEqual(len(names), 107)
                    if query.startswith("official:"):
                        self.assertEqual(result["total_matches"], 101)
                    cards = result.get("official", result["workflows"])
                    self.assertEqual([c["name"] for c in cards], ["official:series-ready-0", "official:series-ready-1"])
                    lacking = result["not_ready"]
                    self.assertEqual((lacking["total"], lacking["more"]), (6, 3))
                    self.assertEqual([(c["name"], c["lacks"]) for c in lacking["templates"]],
                                     [(f"official:series-missing-{i}", ["Absent"]) for i in range(3)])
                else:
                    self.assertEqual(result["official_templates"], {"ready": 108, "not_ready": 7, "how": templates.ALL_READY})

    def test_mcp_discovery_and_existing_canvas_reader(self):
        with mock.patch.object(mcp_tools,"_list_recipes",return_value=[]), mock.patch.object(mcp_tools,"plans",return_value={}), \
                mock.patch.object(mcp_tools.example_workflows,"for_ai",return_value=[]), \
                mock.patch.object(mcp_tools,"get_recipes_dir",return_value=str(self.root)):
            self.assertNotIn("official",mcp_tools.list_workflows())
            self.assertEqual({k: v for k, v in mcp_tools.list_workflows()["official_templates"].items() if k != "how"},
                             {"ready": 7, "not_ready": 1}, "no search word: how many, and how to list them")
            self.assertEqual(len(mcp_tools.list_workflows("official:", limit=20)["workflows"]), 7, "asked by name: up to the limit")
            for cards in (mcp_tools.list_workflows("official:", limit=5)["workflows"],mcp_tools.list_workflows("pose")["official"]):
                self.assertEqual(len(cards),5)
                self.assertEqual(set(cards[0]),{"name","title","status"})
                self.assertEqual(cards[0]["name"],"official:pose-0")
            lacking = mcp_tools.list_workflows("official:nested")
            self.assertEqual((lacking["total_matches"], lacking["workflows"]), (0, []), "only ready ones are listed")
            self.assertEqual(lacking["not_ready"]["total"], 1)
            self.assertEqual(lacking["not_ready"]["templates"], [{"name": "official:nested", "title": "Pose nested",
                             "status": "missing_nodes", "lacks": ["UNETLoader", "nested/model.safetensors (diffusion_models)"]}])
            self.assertIn("download_missing_models", lacking["not_ready"]["note"])
            self.assertEqual(mcp_tools.list_workflows("pose")["not_ready"]["templates"][0]["name"], "official:nested")
            self.assertNotIn("more", lacking["not_ready"], "all of them named")
            for i in range(4):
                self.template(f"lack-{i}", [node("UNETLoader", ["absent.safetensors"])])
            self.index()
            many = mcp_tools.list_workflows("official:lack")["not_ready"]
            self.assertEqual((many["total"], len(many["templates"]), many["more"]), (4, 3, 1), "named 3 of 4: one more")
            self.assertNotIn("templates", mcp_tools.list_workflows("official:")["not_ready"], "no word: a count only")
            for word in ("official", "官方模板", " Templates "):
                self.assertEqual(mcp_tools.list_workflows(word)["workflows"], mcp_tools.list_workflows("official:")["workflows"])
            self.assertEqual(mcp_tools.list_workflows("nothing-matches-this")["official"], [], "the key shows even when empty")
            self.assertNotIn("not_ready", mcp_tools.list_workflows("official:pose-1"))
        with mock.patch.object(mcp_canvas_edit,"_page",return_value={"opened":"Pose pose-0"}) as page:
            mcp_canvas_edit.open_workflow({}, "official:pose-0")
            action, args = page.call_args.args
            self.assertEqual((action,args["filename"]),("open_workflow","official:pose-0"))
            self.assertEqual(args["titles"], templates.entry("pose-0")["title"], "the page names the tab in the user's language")
        from api import ai_tasks
        for tool in ("open_workflow", "run_workflow"):
            self.assertEqual(ai_tasks.results_of(tool, {"workflow": "official:pose-0"}, {}),
                             [{"type": "template", "name": "pose-0", "title": templates.entry("pose-0")["title"],
                               "about": templates.entry("pose-0")["description"],
                               "thumb": "/anomalous/official_templates/thumb?name=pose-0"}], tool)
        for name in ("official:absent", "official:../x", "my saved one", ""):
            self.assertEqual(ai_tasks.results_of("open_workflow", {"workflow": name}, {}), [], name)
        with self.assertRaises(mcp_tools.ToolError):
            mcp_fill.opening("official:absent")
        async def exercise():
            app = web.Application()
            routes.register_routes(app)
            app.router.add_get("/anomalous/recipe_full", recipes.api_get_recipe_full)
            async with TestClient(TestServer(app)) as client:
                r = await client.get("/anomalous/recipe_full", params={"filename":args["filename"]})
                self.assertEqual((await r.json())["data"]["workflow"],templates.workflow("pose-0"))
                (self.root/"pose-0-1.png").write_bytes(b"fixture")
                thumb = await client.get("/anomalous/official_templates/thumb?name=pose-0")
                self.assertEqual((thumb.content_type, await thumb.read()), ("image/png", b"fixture"))
                r = await client.get("/anomalous/official_templates?only_runnable=1&limit=1")
                self.assertEqual((await r.json())["total"],7)
                for suffix,code in (("?limit=0",400),("?hide_paid=true",400),("/detail?name=unknown",404),
                                    ("/thumb?name=../pose-0",400),("/detail?name=nested",200)):
                    self.assertEqual((await client.get("/anomalous/official_templates"+suffix)).status,code)
        asyncio.run(exercise())
