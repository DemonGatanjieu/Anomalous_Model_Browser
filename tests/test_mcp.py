"""The MCP endpoint: both protocol eras, who may connect, and the read-only tools."""
import asyncio
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from aiohttp.test_utils import make_mocked_request

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import (  # noqa: E402
    ai_callers, ai_gates, ai_model_choice, ai_panels, ai_tasks, lora_info, mcp_actions, mcp_apps, mcp_bridge, mcp_canvas_edit, mcp_model_use, mcp_server,
    mcp_task_tools, mcp_tools,
)

MODERN = "2026-07-28"
CTX = {"base_url": "http://127.0.0.1:1"}
# Every call is kept as an AI workbench step: keep them in a temporary folder, never the user's.
_AI_TASKS = tempfile.mkdtemp(prefix="amb_mcp_ai_tasks_")
ai_tasks.tasks_dir = lambda: _AI_TASKS
ai_tasks._tasks = None
_GATES = tempfile.mkdtemp(prefix="amb_mcp_gates_")
ai_gates._path = lambda: os.path.join(_GATES, "ai_gates.json")
ai_model_choice._path = lambda: os.path.join(_GATES, "ai_model_choice.json")  # no model chosen for: the library is not read


def meta(version=MODERN):
    return {"io.modelcontextprotocol/protocolVersion": version,
            "io.modelcontextprotocol/clientInfo": {"name": "test", "version": "1"},
            "io.modelcontextprotocol/clientCapabilities": {}}


def post(body, headers=None, remote="127.0.0.1", method="POST"):
    """Runs the endpoint on one request; returns (status, parsed body or None)."""
    transport = mock.Mock()
    transport.get_extra_info.side_effect = lambda key, default=None: (remote, 5555) if key == "peername" else default
    request = make_mocked_request(method, "/anomalous/mcp", transport=transport,
                                  headers={"Host": "127.0.0.1:8188", "Content-Type": "application/json", **(headers or {})})
    request.json = lambda: asyncio.sleep(0, body)
    response = asyncio.run(mcp_server.api_mcp(request))
    text = getattr(response, "text", None)
    return response.status, json.loads(text) if text else None


def modern_headers(method, name=None):
    headers = {"MCP-Protocol-Version": MODERN, "Mcp-Method": method}
    if name is not None:
        headers["Mcp-Name"] = name
    return headers


class ProtocolTests(unittest.TestCase):
    def test_a_request_notes_who_called_for_the_connect_guide(self):
        self.addCleanup(ai_callers._seen.clear)
        ai_callers._seen.clear()
        post({"jsonrpc": "2.0", "id": 1, "method": "ping"}, headers={"User-Agent": "claude-code/2.1"})
        self.assertEqual(ai_callers.latest()["client"], "Claude Code")
        post({"jsonrpc": "2.0", "method": "notifications/initialized"}, headers={"User-Agent": "cursor/1"})
        self.assertEqual(ai_callers.latest()["client"], "Claude Code", "a notification is not a call")
        post({"jsonrpc": "2.0", "id": 2, "method": "ping"}, headers={"User-Agent": "cursor/1"}, remote="10.0.0.9")
        self.assertEqual(ai_callers.latest()["client"], "Claude Code", "another computer is turned away first")

    def test_non_string_tool_names_return_protocol_error(self):
        for name in ([], {}, 123):
            status, body = post({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name}})
            self.assertEqual(status, 200)
            self.assertEqual(body["error"]["code"], -32602)

    def test_legacy_clients_initialize_then_list_tools(self):
        status, body = post({"jsonrpc": "2.0", "id": 1, "method": "initialize",
                             "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "c", "version": "1"}}})
        self.assertEqual(status, 200)
        self.assertEqual(body["result"]["protocolVersion"], "2025-06-18")
        self.assertIn("tools", body["result"]["capabilities"])
        self.assertEqual(post({"jsonrpc": "2.0", "method": "notifications/initialized"})[0], 202)
        status, body = post({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}, {"MCP-Protocol-Version": "2025-06-18"})
        names = [tool["name"] for tool in body["result"]["tools"]]
        self.assertIn("search_models", names)
        self.assertNotIn("resultType", body["result"])  # legacy shape
        reading = [tool for tool in body["result"]["tools"] if tool["name"] in mcp_tools.TOOLS]
        self.assertTrue(reading and all(tool["annotations"]["readOnlyHint"] for tool in reading))
        # An unknown legacy version is answered with the latest one we speak.
        status, body = post({"jsonrpc": "2.0", "id": 3, "method": "initialize", "params": {"protocolVersion": "2030-01-01"}})
        self.assertEqual(body["result"]["protocolVersion"], "2025-11-25")

    def test_every_tool_is_listed(self):
        status, body = post({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}, {"MCP-Protocol-Version": "2025-06-18"})
        self.assertEqual({tool["name"] for tool in body["result"]["tools"]}, set(mcp_server.TOOLS), "AI apps pick what they need themselves")

    def test_modern_requests_are_stateless_and_headers_must_match(self):
        status, body = post({"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {"_meta": meta()}},
                            modern_headers("tools/list"))
        self.assertEqual(status, 200)
        self.assertEqual(body["result"]["resultType"], "complete")
        self.assertEqual(body["result"]["cacheScope"], "public")
        status, body = post({"jsonrpc": "2.0", "id": 2, "method": "server/discover", "params": {"_meta": meta()}},
                            modern_headers("server/discover"))
        self.assertIn(MODERN, body["result"]["supportedVersions"])
        # Header missing, or naming another tool than the body.
        status, body = post({"jsonrpc": "2.0", "id": 3, "method": "tools/list", "params": {"_meta": meta()}})
        self.assertEqual((status, body["error"]["code"]), (400, -32020))
        call = {"jsonrpc": "2.0", "id": 4, "method": "tools/call",
                "params": {"name": "scan_report", "arguments": {}, "_meta": meta()}}
        status, body = post(call, modern_headers("tools/call", "search_models"))
        self.assertEqual((status, body["error"]["code"]), (400, -32020))
        # A base64-encoded Mcp-Name is decoded before comparing.
        with mock.patch.object(mcp_tools, "_summarize", return_value=dict.fromkeys(
                ("total", "matched", "unmatched", "new", "pending"), 0) | {"unmatched_models": [], "new_models": []}), \
                mock.patch.object(mcp_tools, "last_scan_path", return_value="no such file"):
            status, body = post(call, modern_headers("tools/call", "=?base64?c2Nhbl9yZXBvcnQ=?="))
        self.assertEqual(status, 200)
        self.assertFalse(body["result"]["isError"])

    def test_versions_and_methods_we_do_not_speak(self):
        status, body = post({"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {"_meta": meta("2030-01-01")}},
                            {"MCP-Protocol-Version": "2030-01-01", "Mcp-Method": "tools/list"})
        self.assertEqual((status, body["error"]["code"]), (400, -32022))
        self.assertIn(MODERN, body["error"]["data"]["supported"])
        status, body = post({"jsonrpc": "2.0", "id": 2, "method": "sampling/createMessage", "params": {"_meta": meta()}},
                            modern_headers("sampling/createMessage"))
        self.assertEqual((status, body["error"]["code"]), (404, -32601))
        self.assertEqual(post({}, method="GET")[0], 405)
        self.assertEqual(post([{"jsonrpc": "2.0", "id": 1, "method": "ping"}])[0], 400)  # no batches

    def test_only_this_computer_may_connect(self):
        ping = {"jsonrpc": "2.0", "id": 1, "method": "ping"}
        self.assertEqual(post(ping)[0], 200)
        self.assertEqual(post(ping, remote="192.168.1.20")[0], 403)
        self.assertEqual(post(ping, {"X-Forwarded-For": "8.8.8.8"})[0], 403)  # behind a proxy
        self.assertEqual(post(ping, {"Origin": "http://evil.example"})[0], 403)  # a web page
        self.assertEqual(post(ping, {"Host": "evil.example:8188"})[0], 403)  # DNS rebinding
        self.assertEqual(post(ping, {"Origin": "http://localhost:8188"})[0], 200)


class ToolTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(os.path.realpath(self.temp.name))  # the tools resolve short Windows names

    def tearDown(self):
        self.temp.cleanup()

    def test_overview_crosses_base_labels_with_drawing_components_in_one_pass(self):
        rows = [("loras", "SDXL"), ("checkpoints", "SDXL"), ("loras", "SDXL"), ("vae", "SDXL"),
                ("loras", ""), ("unet", "Flux")] + [("checkpoints", f"Tie {i}") for i in range(9)]
        assets = [(kind, 0, "root", str(i)) for i, (kind, _) in enumerate(rows)]
        with mock.patch.object(mcp_tools, "_each_model", return_value=iter(assets)), mock.patch.object(
                mcp_tools, "get_metadata", side_effect=lambda path: {"baseModel": rows[int(path)][1]}) as meta, mock.patch.object(
                mcp_tools, "_summarize", return_value=dict.fromkeys(("total", "matched", "unmatched", "new", "pending"), 0)), mock.patch.object(mcp_tools, "_list_notebooks", return_value=[]), mock.patch.object(
                mcp_tools, "_list_recipes", return_value=[]), mock.patch.object(mcp_tools, "get_recipes_dir", return_value="unused"), mock.patch.object(
                mcp_tools, "_list_materials", return_value=[]), mock.patch.object(mcp_tools, "get_materials_dir", return_value="unused"):
            report = mcp_tools.library_overview()
        families = report["top_drawing_families"]
        self.assertEqual(list(families), ["SDXL", "Flux"] + [f"Tie {i}" for i in range(6)])
        self.assertEqual(families["SDXL"], {"loras": 2, "checkpoints": 1})
        self.assertEqual((report["models_by_base_model"]["SDXL"], report["models_by_base_model"]["unknown"]), (4, 1))
        self.assertEqual(meta.call_count, len(assets))

    def test_search_and_detail_of_models(self):
        (self.root / "sub").mkdir()
        lora = self.root / "sub" / "neon_city.safetensors"
        lora.write_bytes(b"x")
        (self.root / "plain.ckpt").write_bytes(b"x")
        files = [("loras", 0, str(self.root), str(lora)), ("loras", 0, str(self.root), str(self.root / "plain.ckpt"))]
        metas = {str(lora): {"name": "Neon City", "baseModel": "SDXL 1.0", "trainedWords": ["neon"], "info_source": "civitai",
                             "description": "<p>Bright <b>lights</b></p>", "custom_notes": "mine", "ai_note": "streets after dark"},
                 str(self.root / "plain.ckpt"): {"info_source": ""}}
        # ComfyUI's LoRA loader lists the whole loras folder (with its own separators).
        listed = ["plain.ckpt", "sub\\neon_city.safetensors"]
        info = {"LoraLoader": {"input": {"required": {"lora_name": [listed]}}}}
        tools = mcp_model_use.MODEL_TOOLS
        with mock.patch.object(mcp_tools, "_iter_search_models", return_value=files), \
                mock.patch.object(mcp_tools, "get_metadata", side_effect=lambda path: metas[path]), \
                mock.patch.object(mcp_tools, "resolve_folder_subdir", side_effect=lambda t, i, s: (str(self.root), str(self.root / s.strip("/")))), \
                mock.patch.object(mcp_canvas_edit, "object_info", return_value=info), \
                mock.patch.object(mcp_model_use.folder_paths, "get_filename_list", return_value=listed):
            found = mcp_tools.call_tool(tools, "search_models", {"query": "neon sdxl"}, CTX)["structuredContent"]
            self.assertEqual(found["total_matches"], 1)
            model = found["models"][0]
            self.assertEqual((model["model_id"], model["source"], found["loaded_by"]), ("loras:0:sub/neon_city.safetensors", "civitai", {"loras": ["LoraLoader"]}))
            self.assertEqual(mcp_tools.call_tool(tools, "search_models", {"source": "not_scanned"}, CTX)["structuredContent"]["total_matches"], 1)
            for kind, count in (("lora", 2), ("LoRAs", 2), ("checkpoints", 0)):
                self.assertEqual(mcp_tools.call_tool(tools, "search_models", {"type": kind}, CTX)["structuredContent"]["total_matches"], count, kind)
            detail = mcp_tools.call_tool(tools, "get_model", {"model_id": model["model_id"]}, CTX)["structuredContent"]
            self.assertEqual((detail["description"], detail["user_notes"], detail["loaded_by"]), ("Bright lights", "mine", ["LoraLoader"]))
            noted = mcp_tools.call_tool(tools, "search_models", {"query": "after dark"}, CTX)["structuredContent"]["models"]
            self.assertEqual([(found["model_id"], found["note_for_ai"]) for found in noted], [(model["model_id"], "streets after dark")],
                             "the user's note for the AI is found by and given")
            self.assertNotIn("note_for_ai", mcp_tools.call_tool(tools, "search_models", {"type": "lora", "source": "not_scanned"}, CTX)["structuredContent"]["models"][0])
            for bad in ("loras:0:../../secret.safetensors", "loras:0:sub/missing.safetensors", "nonsense"):
                result = mcp_tools.call_tool(tools, "get_model", {"model_id": bad}, CTX)
                self.assertTrue(result["isError"], bad)

    def test_image_settings_come_from_the_png_and_stay_inside_output(self):
        from PIL import Image, PngImagePlugin
        prompt = {"3": {"class_type": "KSampler", "inputs": {"seed": 42, "model": ["4", 0]}},
                  "4": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "sdxl/base.safetensors"}}}
        info = PngImagePlugin.PngInfo()
        info.add_text("prompt", json.dumps(prompt))
        info.add_text("workflow", json.dumps({"nodes": [], "links": []}))
        Image.new("RGB", (8, 8)).save(self.root / "out.png", pnginfo=info)
        with mock.patch.object(mcp_tools.folder_paths, "get_output_directory", return_value=str(self.root)), \
                mock.patch.object(mcp_tools, "_kept_images", return_value=[{"subfolder": "", "filename": "out.png",
                                                                             "recipe": None, "combo": {"name": "C"}, "prompt": None}]):
            data = mcp_tools.call_tool(mcp_tools.TOOLS, "get_image_info", {"image": "out.png"})["structuredContent"]
            self.assertEqual(data["models_used"], ["sdxl/base.safetensors"])
            sampler = next(node for node in data["nodes"] if node["type"] == "KSampler")
            self.assertEqual(sampler["inputs"], {"seed": 42})  # links are left out
            self.assertEqual(data["kept_as"], {"combo": "C"})
            self.assertIn("open_workflow(workflow='out.png')", data["to_change_it"], "it says the workflow it carries opens")
            self.assertTrue(mcp_tools.call_tool(mcp_tools.TOOLS, "get_image_info", {"image": "../out.png"})["isError"])

    def test_image_info_distinguishes_saved_sampler_settings_missing_and_unreadable_metadata(self):
        from PIL import Image, PngImagePlugin
        sampler = json.dumps({"7": {"class_type": "KSampler", "inputs": {"seed": 81033, "steps": 23}}})
        with mock.patch.object(mcp_tools.folder_paths, "get_output_directory", return_value=str(self.root)), mock.patch.object(
                mcp_tools, "_kept_images", return_value=[]):
            for prompt, expected in [(sampler, None), (None, "No supported PNG generation settings"), ("{broken", "unreadable")]:
                info = PngImagePlugin.PngInfo()
                if prompt is not None:
                    info.add_text("prompt", prompt)
                Image.new("RGB", (8, 8)).save(self.root / "sample.png", pnginfo=info)
                result = mcp_tools.call_tool(mcp_tools.TOOLS, "get_image_info", {"image": "sample.png"})
                data = result["structuredContent"]
                self.assertFalse(data["workflow_embedded"])
                self.assertNotIn("to_change_it", data)
                if expected:
                    self.assertIn(expected, data["note"])
                else:
                    self.assertEqual(data["nodes"][0]["inputs"], {"seed": 81033, "steps": 23})
                    self.assertNotIn("note", data)

            info = PngImagePlugin.PngInfo()
            info.add_text("prompt", sampler)
            info.add_text("workflow", "{broken")
            Image.new("RGB", (8, 8)).save(self.root / "sample.png", pnginfo=info)
            data = mcp_tools.get_image_info("sample.png")[0]
            self.assertFalse(data["workflow_embedded"])
            self.assertIn("workflow_note", data)
            self.assertNotIn("to_change_it", data)
            self.assertEqual(data["nodes"][0]["inputs"]["steps"], 23)

    def test_a_picture_in_the_input_folder_and_its_mask(self):
        from PIL import Image
        picture = Image.new("RGBA", (100, 50), (200, 100, 50, 255))
        picture.paste((200, 100, 50, 0), (10, 5, 30, 25))  # transparent: LoadImage's MASK, what to repaint
        picture.save(self.root / "anomalous_inpaint_x.png")
        Image.new("RGB", (8, 8)).save(self.root / "plain.png")
        with mock.patch.object(mcp_tools.folder_paths, "get_input_directory", return_value=str(self.root)):
            data = mcp_tools.call_tool(mcp_tools.TOOLS, "get_image_info", {"image": "anomalous_inpaint_x.png", "folder": "input", "include_image": True})
            info = data["structuredContent"]
            self.assertEqual((info["folder"], info["width"], info["height"]), ("input", 100, 50))
            self.assertEqual((info["mask"]["share"], info["mask"]["area"]), ("8.0%", "x 10-30%, y 10-50% of the picture"))
            self.assertTrue(info["image_attached"])
            plain = mcp_tools.call_tool(mcp_tools.TOOLS, "get_image_info", {"image": "plain.png", "folder": "input"})["structuredContent"]
            self.assertTrue(plain["mask"].startswith("none"))
            for bad in ("../plain.png", "missing.png"):
                self.assertTrue(mcp_tools.call_tool(mcp_tools.TOOLS, "get_image_info", {"image": bad, "folder": "input"})["isError"], bad)

    def test_bad_arguments_are_tool_errors(self):
        self.assertTrue(mcp_tools.call_tool(mcp_model_use.MODEL_TOOLS, "get_model", {}, CTX)["isError"])
        self.assertTrue(mcp_tools.call_tool(mcp_model_use.MODEL_TOOLS, "search_models", {"delete": True}, CTX)["isError"])


class BridgeTests(unittest.TestCase):
    """A canvas action waits for the one page that claims it."""

    def server(self, sockets=True):
        sent = []
        server = mock.Mock(sockets={"a": object()} if sockets else {})
        server.send_sync.side_effect = lambda event, data: sent.append(data)
        return server, sent

    def test_the_page_that_did_the_last_action_gets_the_next(self):
        def waiting():
            request_id = f"r{len(mcp_bridge._waiting)}-{id(object())}"
            mcp_bridge._waiting[request_id] = {"event": threading.Event(), "claimed": False, "outcome": None, "required": None,
                                               "sent": time.monotonic()}
            self.addCleanup(mcp_bridge._waiting.pop, request_id, None)
            return request_id

        import threading
        import time
        with mock.patch.dict(mcp_bridge._last, {"page": None}):
            self.assertTrue(mcp_bridge.claim(waiting(), page="A"), "the first page that asks")
            second = waiting()
            self.assertEqual(mcp_bridge.claim(second, page="B"), "later", "B waits while A may still take it")
            self.assertTrue(mcp_bridge.claim(second, page="A"))
            third = waiting()
            mcp_bridge._waiting[third]["sent"] -= mcp_bridge.HOLD_SECONDS + 1
            self.assertTrue(mcp_bridge.claim(third, page="B"), "A did not come: closed, so B goes on")
            self.assertEqual(mcp_bridge._last["page"], "B")
            self.assertTrue(mcp_bridge.claim(waiting()), "a page without an id: the first claim wins as before")

    def test_first_claim_wins_and_its_outcome_is_returned(self):
        server, sent = self.server()

        def page():
            while not sent:
                pass
            request_id = sent[0]["id"]
            self.assertTrue(mcp_bridge.claim(request_id))
            self.assertFalse(mcp_bridge.claim(request_id))  # a second tab
            self.assertTrue(mcp_bridge.resolve(request_id, {"ok": True, "value": {"nodes": 3}}))

        import threading
        with mock.patch.object(mcp_bridge, "_server", return_value=server):
            thread = threading.Thread(target=page)
            thread.start()
            value = mcp_bridge.ask_page("describe_canvas", timeout=5)
            thread.join()
        self.assertEqual(value, {"nodes": 3})
        self.assertEqual(sent[0]["action"], "describe_canvas")
        self.assertFalse(mcp_bridge.resolve(sent[0]["id"], {"ok": True}))  # nobody waits any more

    def test_no_page_or_no_answer_is_a_tool_error(self):
        server, _sent = self.server(sockets=False)
        with mock.patch.object(mcp_bridge, "_server", return_value=server):
            result = mcp_tools.call_tool(mcp_server.TOOLS, "describe_canvas", {}, {"base_url": "http://127.0.0.1:1"})
        self.assertTrue(result["isError"])
        self.assertIn("not open", result["content"][0]["text"])
        server, _sent = self.server()
        with mock.patch.object(mcp_bridge, "_server", return_value=server),                 mock.patch.object(mcp_bridge, "TIMEOUT_SECONDS", 0.05):
            with self.assertRaises(mcp_bridge.PageUnavailable):
                mcp_bridge.ask_page("describe_canvas", timeout=0.05)
        self.assertEqual(mcp_bridge._waiting, {})

    def test_a_refusal_from_the_page_reaches_the_ai(self):
        with mock.patch.object(mcp_actions, "ask_page", side_effect=mcp_bridge.PageRefused("Node 9 has no model drop-down.")),                 mock.patch.object(mcp_actions, "_resolve_model", return_value=("loras", 0, "/m", "/m/a.safetensors")):
            result = mcp_tools.call_tool(mcp_server.TOOLS, "set_model", {"node_id": 9, "model_id": "loras:0:a.safetensors"}, {})
        self.assertTrue(result["isError"])
        self.assertIn("Node 9", result["content"][0]["text"])

    def test_bridge_route_is_local_only(self):
        transport = mock.Mock()
        transport.get_extra_info.side_effect = lambda key, default=None: ("10.0.0.5", 1) if key == "peername" else default
        request = make_mocked_request("POST", "/anomalous/mcp/bridge", transport=transport, headers={"Host": "127.0.0.1:8188"})
        request.json = lambda: asyncio.sleep(0, {"id": "x", "claim": True})
        self.assertEqual(asyncio.run(mcp_server.api_mcp_bridge(request)).status, 403)


class ServerActionTests(unittest.TestCase):
    """Actions that go through this server's own routes."""
    CTX = {"base_url": "http://127.0.0.1:8188"}

    def test_run_requires_exact_receipts_and_retains_partial_batches(self):
        with mock.patch.object(mcp_actions, "ask_page", return_value={"prompt_ids": ["p1"], "queued": 99}) as ask:
            got = mcp_actions.run_workflow(self.CTX, 2)
        self.assertEqual(got["queued"], 1)
        self.assertIn("submission_error", got)
        self.assertEqual(ask.call_args.kwargs["required_capability"], "prompt_ids")
        for reply in ({"queued": 1}, {"prompt_ids": []}, {"prompt_ids": ["a", "a"]}, {"prompt_ids": [{}]}):
            with mock.patch.object(mcp_actions, "ask_page", return_value=reply), self.assertRaises(mcp_tools.ToolError):
                mcp_actions.run_workflow(self.CTX, 2)

    def test_several_prompts_are_queued_in_order_as_one_run(self):
        filled, receipts = [], iter([{"prompt_ids": ["a1", "a2"]}, {"prompt_ids": ["b1", "b2"]}, {"refusal": None}])
        fill = lambda ctx, workflow, **slots: filled.append((workflow, slots)) or {"prompt": slots.get("prompt")}
        with mock.patch.object(mcp_actions.mcp_fill, "fill", side_effect=fill),                 mock.patch.object(mcp_actions, "ask_page", side_effect=lambda *a, **k: next(receipts)):
            got = mcp_actions.run_workflow(self.CTX, 2, workflow="w", prompts=["a cat", "a dog"], seed=7)
        self.assertEqual(filled, [("w", {"seed": 7, "prompt": "a cat"}), ("w", {"seed": 7, "prompt": "a dog"})])
        self.assertEqual((got["prompt_ids"], got["requested"]), (["a1", "a2", "b1", "b2"], 4))
        self.assertEqual(got["by_prompt"], [{"prompt": 1, "prompt_ids": ["a1", "a2"]}, {"prompt": 2, "prompt_ids": ["b1", "b2"]}])
        self.assertNotIn("submission_error", got)
        # One refused part way: what was queued stays, and the answer says where it stopped.
        receipts = iter([{"prompt_ids": ["a1"]}, {"submission_error": "bad node"}])
        with mock.patch.object(mcp_actions.mcp_fill, "fill", return_value=None),                 mock.patch.object(mcp_actions, "ask_page", side_effect=lambda *a, **k: next(receipts)):
            got = mcp_actions.run_workflow(self.CTX, prompts=["a", "b", "c"])
        self.assertEqual(got["prompt_ids"], ["a1"])
        self.assertIn("Prompt 2 was not queued: bad node", got["submission_error"])
        for wrong in ({"prompts": []}, {"prompts": ["x", " "]}, {"prompts": ["x"] * 9}, {"prompts": "x"},
                      {"prompts": ["x"], "prompt": "y"}, {"prompts": ["x"] * 5, "batch": 4}):
            with self.subTest(wrong=wrong), mock.patch.object(mcp_actions, "ask_page") as ask, self.assertRaises(mcp_tools.ToolError):
                mcp_actions.run_workflow(self.CTX, **wrong)
            ask.assert_not_called()

    def test_old_page_cannot_claim_a_tracked_run(self):
        server = mock.Mock(sockets={"test": object()})
        server.send_sync.side_effect = lambda event, data: self.assertFalse(mcp_bridge.claim(data["id"]))
        with mock.patch.object(mcp_bridge, "_server", return_value=server):
            with self.assertRaisesRegex(mcp_bridge.PageRefused, "Refresh"):
                mcp_bridge.ask_page("run_workflow", required_capability="prompt_ids", timeout=1)
        self.assertEqual(mcp_bridge._waiting, {})

    def test_scanning_picked_models_groups_them_by_folder(self):
        calls = []
        models = {"loras:0:a/x.safetensors": ("loras", 0, "/m", "/m/a/x.safetensors"),
                  "loras:0:a/y.safetensors": ("loras", 0, "/m", "/m/a/y.safetensors")}
        with mock.patch.object(mcp_actions, "_resolve_model", side_effect=lambda mid: models[mid]),                 mock.patch.object(mcp_actions.os.path, "relpath", side_effect=lambda f, b: f[len(b) + 1:]),                 mock.patch.object(mcp_actions, "_local", side_effect=lambda ctx, m, p, body=None, **k: calls.append(body) or (200, {"status": "ok"})):
            result = mcp_tools.call_tool(mcp_server.TOOLS, "scan_models", {"what": "models", "model_ids": list(models)}, self.CTX)
        self.assertFalse(result["isError"])
        self.assertEqual(calls[0]["targets"], [{"type": "loras", "path_idx": 0, "subfolder": "/a", "files": ["x.safetensors", "y.safetensors"]}])
        with mock.patch.object(mcp_actions, "_local", return_value=(409, {"status": "error"})):
            busy = mcp_tools.call_tool(mcp_server.TOOLS, "scan_models", {}, self.CTX)
        self.assertIn("already running", busy["content"][0]["text"])

    def test_speak_queues_the_tts_node_and_waits_for_the_file(self):
        posted = []

        def local(ctx, method, path, body=None, **kwargs):
            if path == "/anomalous_tts/characters":
                return 200, {"characters": [{"name": "Arona", "language": "ja", "emotions": {"happy": {}}}]}
            if path == "/prompt":
                posted.append(body)
                return 200, {"prompt_id": "p1"}
            return 200, {"p1": {"status": {"completed": True},
                                "outputs": {"2": {"audio": [{"subfolder": "audio/Arona", "filename": "Arona_00001.flac"}]}}}}

        with mock.patch.object(mcp_actions, "_local", side_effect=local),                 mock.patch.object(mcp_actions, "HISTORY_POLL_SECONDS", 0):
            data = mcp_tools.call_tool(mcp_server.TOOLS, "speak", {"character": "Arona", "text": "Sensei!", "seed": 7}, self.CTX)["structuredContent"]
            missing = mcp_tools.call_tool(mcp_server.TOOLS, "speak", {"character": "Nobody", "text": "hi"}, self.CTX)
        self.assertEqual(data["files"], ["audio/Arona/Arona_00001.flac"])
        node = posted[0]["prompt"]["1"]
        self.assertEqual((node["class_type"], node["inputs"]["text"], node["inputs"]["seed"]), ("AnomalousTTS_CharacterSpeech", "Sensei!", 7))
        self.assertEqual(posted[0]["prompt"]["2"]["inputs"]["filename_prefix"], "audio/Arona/Arona")
        self.assertTrue(missing["isError"])

    def test_acting_tools_are_marked_and_none_deletes(self):
        for name, tool in mcp_server.TOOLS.items():
            annotations = tool["spec"]["annotations"]
            self.assertNotIn("delete", name)
            if name in mcp_actions.ACTIONS and name not in ("describe_canvas", "check_workflow_models", "list_voices"):
                self.assertFalse(annotations["readOnlyHint"], name)


class NodeComboTests(unittest.TestCase):
    def test_a_node_structure_combo_is_listed_by_slot(self):
        note = {"name": "Flux", "data": {"kind": "nodes", "values": {"s1": "Flux\\a.safetensors", "s2": "a cat"},
                 "structure": {"nodes": [{"type": "UNETLoader", "name": "UNet"}, {"type": "CLIPTextEncode"}],
                               "slots": [{"id": "s1", "kind": "model", "folder": "diffusion_models", "label": "Main"},
                                         {"id": "s2", "kind": "text", "label": "Positive"}]}}}
        with mock.patch.object(mcp_tools, "_list_notebooks", return_value=[note]):
            result = mcp_tools.list_combos("cat")
        combo = result["combos"][0]
        self.assertEqual(combo["models"], [{"slot": "Main", "folder": "diffusion_models", "file": "a.safetensors"}])
        self.assertEqual(combo["texts"], [{"slot": "Positive", "text": "a cat"}])
        self.assertEqual(combo["nodes"], ["UNet", "CLIPTextEncode"])


    def test_combo_candidates_and_named_recorded_controls(self):
        slots = [
            {"id": "s1", "node": "power", "kind": "model", "folder": "loras", "widget": "lora_2", "field": "lora"},
            {"id": "s2", "node": "core", "kind": "model", "folder": "loras", "widget": "lora_name"},
            {"id": "s3", "node": "clip", "kind": "text", "widget": "text"},
        ]
        nodes = [{"key": "power", "mode": 4, "rows": [None, {"on": False, "strength": 0, "strengthTwo": None}]},
                 {"key": "core", "type": "LoraLoader", "widgets": [["strength_model", 0.5], ["strength_clip", -0.25]]}]
        card = {"name": "Ink", "data": {"kind": "nodes", "values": {"s1": "a.pt", "s2": "b.pt", "s3": "portrait"},
                                        "structure": {"slots": slots, "nodes": nodes}}}
        other = {"name": "Ink night", "data": {"loras": ["v1.pt", {"filename": "v2.pt"}], "promptEn": "portrait, " * 100}}
        with mock.patch.object(mcp_tools, "_list_notebooks", return_value=[other, card]):
            candidates = mcp_tools.list_combos("portrait")["combos"]
            self.assertEqual([x["loras"] for x in candidates], [["v1.pt", "v2.pt"], ["a.pt", "b.pt"]])
            self.assertNotIn("texts", candidates[1])
            self.assertNotIn("main_model", candidates[1])  # a LoRA-only structure has no checkpoint
            self.assertLess(len(candidates[0]["prompt_preview"]), 100)
            models = mcp_tools.list_combos("Ink", limit=1)["combos"][0]["models"]
            self.assertEqual(models[0], {"slot": "lora_2", "folder": "loras", "file": "a.pt",
                                         "strength_model": 0, "on": False, "node_state": "bypassed"})
            self.assertEqual((models[1]["strength_model"], models[1]["strength_clip"]), (0.5, -0.25))
            self.assertNotIn("on", models[1])
            card["data"]["structure"]["links"] = [{"to": "core", "toName": "strength_clip"}]
            self.assertNotIn("strength_clip", mcp_tools.list_combos("Ink")["combos"][0]["models"][1])
            self.assertEqual(mcp_tools.list_combos("Ink night")["combos"][0]["loras"], ["v1.pt", "v2.pt"])


class DownloadToolTests(unittest.TestCase):
    def test_status_is_summarised(self):
        jobs = {"jobs": [{"rel": "Flux/a.safetensors", "type": "loras", "state": "running", "error": "", "received": 50,
                          "total": 200, "verified": False, "value": "Flux\a.safetensors"}]}
        with mock.patch.object(mcp_actions, "_local", return_value=(200, jobs)):  # run_status(downloads=true) asks it
            result = mcp_task_tools.run_status({"base_url": "http://127.0.0.1:8188"}, downloads=True)
        self.assertEqual(result["downloads"][0]["percent"], 25)
        self.assertEqual(result["downloads"][0]["file"], "Flux/a.safetensors")

    def test_download_model_needs_a_source_and_goes_through_the_page(self):
        with self.assertRaises(mcp_tools.ToolError):
            mcp_actions.download_model({}, "loras")
        with mock.patch.object(mcp_actions, "ask_page", return_value={"started": True}) as ask:
            mcp_actions.download_model({}, "loras", url="https://civitai.com/models/1?modelVersionId=2")
        action, args, _timeout = ask.call_args.args
        self.assertEqual((action, args["type"], args["folder"]), ("download_model", "loras", None))
        with mock.patch.object(mcp_actions, "ask_page", return_value={"started": []}) as ask:
            mcp_actions.download_missing_models({}, ["a.safetensors"])
        self.assertEqual(ask.call_args.args[:2], ("download_missing", {"names": ["a.safetensors"]}))


class LoraHeaderTests(unittest.TestCase):
    """add_lora wires the CLIP line only for LoRAs that train the text encoder."""

    def lora(self, keys):
        import struct
        header = json.dumps({"__metadata__": {}, **{key: {"dtype": "F16", "shape": [1], "data_offsets": [0, 2]} for key in keys}}).encode()
        path = Path(self.temp.name) / f"l{len(keys)}_{keys[0][:8]}.safetensors"
        path.write_bytes(struct.pack("<Q", len(header)) + header + b"\0\0")
        return str(path)

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.temp.cleanup()

    def test_text_encoder_weights_are_told_from_the_header(self):
        self.assertTrue(lora_info.trains_text_encoder(self.lora(["lora_te_text_model.x.alpha", "lora_unet_a.alpha"])))
        self.assertTrue(lora_info.trains_text_encoder(self.lora(["lora_te1_x.alpha", "lora_te2_x.alpha"])))
        self.assertFalse(lora_info.trains_text_encoder(self.lora(["lora_unet_double_blocks.alpha"])))  # Flux
        self.assertFalse(lora_info.trains_text_encoder(self.lora(["diffusion_model.blocks.0.lora_A.weight"])))  # Anima
        self.assertTrue(lora_info.trains_text_encoder(str(Path(self.temp.name) / "old.ckpt")))  # unknown: assume it does


    def test_tool_call_records_in_flight_step_and_piggybacks_pending_user_input(self):
        task = ai_tasks.start_task("画一张白毛魔女")
        ai_panels.leave_message(task["id"], "背景加点星光")
        seen_in_flight = []

        def fake_summarize():
            current = ai_tasks.get_task(task["id"])
            seen_in_flight.append([s["state"] for s in current["steps"] if s["tool"] == "scan_report"])
            return dict.fromkeys(("total", "matched", "unmatched", "new", "pending"), 0) | {"unmatched_models": [], "new_models": []}

        call = {"jsonrpc": "2.0", "id": 9, "method": "tools/call",
                "params": {"name": "scan_report", "arguments": {"task": task["id"]}, "_meta": meta()}}
        with mock.patch.object(mcp_tools, "_summarize", side_effect=fake_summarize), \
                mock.patch.object(mcp_tools, "last_scan_path", return_value="no such file"):
            status, body = post(call, modern_headers("tools/call", "scan_report"))
        self.assertEqual(status, 200)
        self.assertEqual(seen_in_flight, [["running"]], "step is visible as running while tool executes")
        steps = [s for s in ai_tasks.get_task(task["id"])["steps"] if s["tool"] == "scan_report"]
        self.assertEqual(len(steps), 1, "same step updated in place without duplicates")
        self.assertEqual(steps[0]["state"], "done")
        msgs = body["result"]["structuredContent"].get("user_messages", [])
        self.assertEqual([m["text"] for m in msgs], ["背景加点星光"])



def rpc(method, params=None, name=None):
    status, body = post({"jsonrpc": "2.0", "id": 1, "method": method, "params": {**(params or {}), "_meta": meta()}},
                        modern_headers(method, name))
    return body


class CardAndPromptTests(unittest.TestCase):
    """MCP Apps (the card in the conversation, mcp_apps.py) and prompts (mcp_prompts.py)."""

    def test_the_card_is_a_resource_named_by_its_tools(self):
        tools = {tool["name"]: tool for tool in rpc("tools/list")["result"]["tools"]}
        self.assertEqual(tools["show_panel"]["_meta"]["ui"]["resourceUri"], mcp_apps.CARD_URI)
        self.assertNotIn("_meta", tools["search_models"])
        self.assertEqual(tools["app_answer"]["_meta"]["ui"]["visibility"], ["app"], "kept from the AI by apps that show cards")
        listed = rpc("resources/list")["result"]["resources"]
        self.assertEqual([item["uri"] for item in listed], [mcp_apps.CARD_URI])
        content = rpc("resources/read", {"uri": mcp_apps.CARD_URI}, mcp_apps.CARD_URI)["result"]["contents"][0]
        self.assertEqual(content["mimeType"], "text/html;profile=mcp-app")
        self.assertIn("ui/initialize", content["text"])
        self.assertNotIn("innerHTML", content["text"], "the card draws text as text")
        self.assertEqual(rpc("resources/read", {"uri": "ui://other"}, "ui://other")["error"]["code"], -32602)
        status, body = post({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}})
        self.assertIn(mcp_apps.EXTENSION, body["result"]["capabilities"]["extensions"])

    def test_the_card_reads_the_task_and_answers_questions_but_never_gates(self):
        shown = rpc("tools/call", {"name": "show_panel", "arguments": {"title": "Pick", "blocks": [
            {"type": "choices", "id": "w", "question": "Which?", "options": [{"id": "a", "label": "A"}, {"id": "b", "label": "B"}]}]}},
            "show_panel")["result"]["structuredContent"]
        before = len(ai_tasks.get_task(ai_tasks.list_tasks()[0]["id"])["steps"])
        view = rpc("tools/call", {"name": "app_task_view", "arguments": {"panel": shown["panel"]}}, "app_task_view")["result"]["structuredContent"]
        self.assertEqual(view["questions"][0]["options"][1], {"id": "b", "label": "B"})
        self.assertTrue(view["open_url"].startswith("http://127.0.0.1"))
        done = rpc("tools/call", {"name": "app_answer", "arguments": {"panel": shown["panel"], "block": "w", "choice": ["b"]}}, "app_answer")
        self.assertFalse(done["result"]["isError"])
        self.assertEqual(len(ai_tasks.get_task(view["task"])["steps"]), before, "the card's calls are not steps")
        got = ai_panels.get_answers("test", shown["panel"])
        self.assertEqual(got["answers"][0]["choice"], ["b"])
        self.assertEqual(set(mcp_apps.APP_TOOLS), {"app_task_view", "app_answer"}, "no tool the AI could reach answers a gate")

    def test_prompts(self):
        names = [item["name"] for item in rpc("prompts/list")["result"]["prompts"]]
        self.assertIn("pick_best", names)
        got = rpc("prompts/get", {"name": "pick_best", "arguments": {"what": "seed"}}, "pick_best")["result"]
        text = got["messages"][0]["content"]["text"]
        self.assertIn("3 variations", text)
        self.assertIn("seed", text)
        self.assertEqual(rpc("prompts/get", {"name": "pick_best", "arguments": {}}, "pick_best")["error"]["code"], -32602)
        self.assertEqual(rpc("prompts/get", {"name": "nope"}, "nope")["error"]["code"], -32602)



class ArgumentTests(unittest.TestCase):
    def test_image_search_with_a_model_id_points_to_the_index(self):
        for key in ("model", "model_id"):
            with self.subTest(key=key):
                result = mcp_tools.call_tool(mcp_server.TOOLS, "search_images", {key: "checkpoints:0:x.sft"}, CTX)
                self.assertTrue(result["isError"])
                self.assertIn("get_model(model_id=…, recent_outputs=true)", result["content"][0]["text"])

    def test_two_prompt_boxes_get_an_actionable_error_before_the_page(self):
        with mock.patch.object(mcp_actions, "ask_page") as page:
            result = mcp_tools.call_tool(mcp_server.TOOLS, "set_prompt", {"positive": "day", "negative": "rain"}, CTX)
        page.assert_not_called()
        self.assertTrue(result["isError"])
        self.assertIn('set_prompt(prompt="...", role="negative")', result["content"][0]["text"])

    def test_a_wrong_argument_is_answered_with_what_the_tool_takes(self):
        result = rpc("tools/call", {"name": "set_prompt", "arguments": {"text": "一只猫", "colour": "red"}}, "set_prompt")["result"]
        self.assertTrue(result["isError"])
        text = result["content"][0]["text"]
        self.assertIn("Unknown arguments ['colour', 'text']; missing ['prompt']", text)
        self.assertIn("set_prompt takes: prompt (needed), role, node_id, find, mode, rewrite", text, "the AI corrects itself in one go")

    def test_connection_endpoint_aliases_are_directional_and_never_overwrite_an_explicit_id(self):
        tool = mcp_server.TOOLS["connect_nodes"]
        def call(args):
            return mcp_tools.call_tool({"connect_nodes": tool}, "connect_nodes", args, CTX)
        with mock.patch("api.mcp_canvas_edit._page", return_value={}) as page:
            result = call({"from_node": 2, "to_node": 6, "input": "model"})
            self.assertFalse(result["isError"])
            self.assertIn("to_node as to_node_id", result["structuredContent"]["arguments_note"])
            sent = page.call_args.args[1]
            self.assertEqual((sent["from_node_id"], sent["to_node_id"], sent["input"]), (2, 6, "model"))
            page.reset_mock()
            for args in ({"from_node": 2, "from_node_id": 1, "to_node": 6},
                         {"from_node": True, "to_node": 6}, {"from_node": 2, "destination": 6}):
                self.assertTrue(call(args)["isError"])
            page.assert_not_called()

    def test_the_one_needed_argument_under_another_name_is_taken(self):
        tools = {"open": {"spec": {"inputSchema": {"properties": {"workflow": {"type": "string"}, "seed": {"type": "integer"}},
                                                   "required": ["workflow"]}},
                          "run": lambda workflow, seed=0: {"opened": workflow}}}
        result = mcp_tools.call_tool(tools, "open", {"name": "exam_txt2img"})
        self.assertFalse(result["isError"])
        self.assertEqual(result["structuredContent"]["opened"], "exam_txt2img")
        self.assertIn("Took name as workflow", result["structuredContent"]["arguments_note"], "so the next call is right")
        for wrong in ({"name": 3}, {"name": "a", "other": "b"}, {"name": True}, {"style": "anime"}):
            with self.subTest(arguments=wrong):
                self.assertTrue(mcp_tools.call_tool(tools, "open", wrong)["isError"], "another type, more than one guess, or a name not known to mean it: asked again")

if __name__ == "__main__":
    unittest.main()
