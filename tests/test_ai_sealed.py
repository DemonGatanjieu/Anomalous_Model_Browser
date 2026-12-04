"""Prompt text, picture names and model names of a private task as tokens (api/ai_sealed.py,
api/ai_sealed_models.py): sealed on the way out of every tool, put back into a call's arguments, the
user's prompt box handing the AI tokens only (and the gist as written), the user's own changes told
sealed. Canary words stand for what must never reach the AI. Temporary folders only."""
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1]), str(PLUGIN / "tests")]

from api import ai_callers, ai_panels, ai_privacy, ai_sealed, ai_sealed_models, ai_sent, ai_task_changes, ai_tasks, mcp_apps, mcp_server, mcp_task_tools  # noqa: E402
from test_mcp import rpc  # noqa: E402  (its module keeps tasks and gates in temporary folders)

SETTING = os.path.join(tempfile.mkdtemp(prefix="amb_sealed_"), "ai_privacy.json")
CANARIES = ("canarypos", "canaryneg", "canaryfile", "canarytrigger", "canaryecho", "canarycombo", "canaryflow", "canarytag", "canarysaved", "canarytab", "canarycanvas")
MODEL_CANARIES = ("canarylora", "Canarycard", "canaryfolder", "canarysha", "civitai.com", "canarymissing")
LORA = "loras:0:canaryfolder/canarylora v2.safetensors"
LIBRARY = [{"id": LORA, "name": "Canarycard Pose", "file": "canarylora v2.safetensors"},
           {"id": "checkpoints:0:Anima.safetensors", "name": "Anima", "file": "Anima.safetensors"}]
INFO = {"CLIPTextEncode": {"input": {"required": {"text": ["STRING", {"multiline": True}], "clip": ["CLIP"]}}},
        "KSampler": {"input": {"required": {"sampler_name": [["euler", "dpmpp_2m"]], "steps": ["INT", {}]}}},
        "SaveImage": {"input": {"required": {"filename_prefix": ["STRING", {}]}}}}


def canary_result(arguments=None):
    """A tool's answer holding every kind of thing a private task keeps: a node's text, prompt fields,
    a picture's name, and what the call was given (a tool echoing its arguments)."""
    data = {"nodes": [{"id": 6, "type": "CLIPTextEncode", "settings": {"text": "canarypos, 1girl"}},
                      {"id": 9, "type": "KSampler", "settings": {"sampler_name": "euler", "steps": 20, "control_after_generate": "fixed"}},
                      {"id": 11, "class_type": "SaveImage", "inputs": {"filename_prefix": "canaryfile"}},
                      {"id": 12, "type": "SomePackNode", "settings": {"wildcard": "canarypos again", "model": "flux.safetensors"}}],
            "prompts": [{"name": "canarysaved words", "positive": "canarypos", "negative": "canaryneg"}],
            "workflows": [{"name": "canaryflow card", "tags": ["canarytag"], "route": "2 passes"}],
            "pictures": [{"made_with": {"recipe": "canaryflow card", "combo": "Some LoRA · canarycombo, 1girl"}}],
            "models": [{"in_cards": ["canaryflow card"]}],
            "combos": [{"name": "Some LoRA · canarycombo, 1girl", "base_model": "Anima"}, {"name": "2", "base_model": "Anima"}],
            "images": [{"image": "sub/canaryfile_00001_.png"}, {"filename": "canaryfile_00002_.png", "subfolder": ""}],
            "trigger_words": ["canarytrigger"], "echo": json.dumps(arguments or {}), "filled": {"prompt": ["6"]},
            "opened": "canarytab night 010203", "canvas": {"workflow": "canarycanvas dusk 101112", "node_count": 3},
            "canvas_tab": {"name": "canarycanvas dusk 101112",
                           "note": 'Anomalous copied the open workflow to a new tab "canarycanvas dusk 101112" for this task.'}}
    return {"content": [{"type": "text", "text": json.dumps(data)}], "structuredContent": data, "isError": False}


def model_result():
    """A tool's answer naming models every way they are written: a model's own entry, a loader's value,
    a sentence, a name cut from a list, a file the library does not have."""
    data = {"models": [{"model_id": LORA, "name": "Canarycard Pose", "file": "canarylora v2.safetensors", "folder": "canaryfolder",
                        "type": "loras", "base_model": "Anima", "trigger_words": ["canarytrigger"], "note_for_ai": "two-person poses",
                        "sha256": "canarysha", "civitai_url": "https://civitai.com/models/1", "author_weight": "0.7"},
                       {"model_id": "checkpoints:0:Anima.safetensors", "name": "Anima", "type": "checkpoints", "base_model": "Anima"}],
            "nodes": [{"id": 4, "type": "LoraLoader", "settings": {"lora_name": "canaryfolder\\canarylora v2.safetensors", "strength_model": 0.7}}],
            "note": "Loaded Canarycard Pose from canarylora v2.safetensors; an Anima LoRA.",
            "more_names": ["Canarycard Pose"], "needs": ["canarymissing thing.safetensors"],
            "error": "not in list: my_canarymissing.safetensors"}
    return {"content": [{"type": "text", "text": json.dumps(data)}, {"type": "text", "text": "see canaryfolder/canarylora v2.safetensors"}],
            "structuredContent": data, "isError": False}


class SealedTests(unittest.TestCase):
    def setUp(self):
        ai_tasks._tasks, ai_tasks._current = None, {}
        for name in os.listdir(ai_tasks.tasks_dir()):
            os.remove(os.path.join(ai_tasks.tasks_dir(), name))
        if os.path.exists(SETTING):
            os.remove(SETTING)
        for patcher in (mock.patch.object(ai_privacy, "_path", lambda: SETTING),
                        mock.patch.object(ai_sealed_models, "_library", return_value=LIBRARY),
                        mock.patch.object(mcp_server, "_node_list", return_value=INFO),
                        mock.patch.object(mcp_task_tools, "_canvas_model", return_value={"name": "Anima/K.safetensors", "params": 2_100_000_000})):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.task = ai_tasks.begin_task("test", "private", new_task=True)["id"]
        ai_privacy.set_private(self.task, True)

    def test_literal_prompt_aliases_and_private_reference_round_trip(self):
        row = {"name": "Specific study", "id": "Specific study", "positive": "rose <lora:Foreign Alias:0.7>",
               "negative": "literal words.safetensors"}
        for data in ({"prompts": [row]}, {"refs": [{"kind": "prompts", "id": row["id"], "details": row}]}):
            def answer():
                return {"structuredContent": data, "content": [{"type": "text", "text": json.dumps(data)}]}
            hidden = ai_sealed.mask(answer(), self.task, {}, "get_toolbox", {"private_ids": [LORA]}, prompts=False)
            self.assertNotIn("Foreign Alias", json.dumps(hidden))
            self.assertIn("rose ", json.dumps(hidden))
            self.assertEqual(ai_sealed.expand(self.task, hidden["structuredContent"]), data)
            private = ai_sealed.mask(answer(), self.task, {}, "get_toolbox")
            for word in ("rose", "Foreign Alias", "literal words", "Specific study"):
                self.assertNotIn(word, json.dumps(private))
            self.assertEqual(ai_sealed.expand(self.task, private["structuredContent"]), data)

    def test_saved_candidates_and_named_controls_in_private_results(self):
        for tool, key, fields in (
            ("list_combos", "combos", {"prompt_preview": "canaryPreview", "texts": [{"slot": "canaryLabel", "text": "canaryText mask.safetensors"}],
             "nodes": ["canaryNode"], "models": [{"file": "canarylora v2.safetensors", "strength_model": 0, "on": False}]}),
            ("list_workflows", "workflows", {"plans": ["canaryName / canaryPlan"], "route": "2 passes: base on canaryRoute", "settings": "canaryParams"}),
        ):
            data = {key: [{"name": "canaryName", **fields}]}
            result = {"structuredContent": data, "content": [{"type": "text", "text": json.dumps(data)}]}
            masked = ai_sealed.mask(result, self.task, INFO, tool, True)
            self.assertNotIn("canary", json.dumps(masked))
            attached = {"refs": [{"kind": key, "id": "canaryName", "details": data[key][0]}]}
            result = ai_sealed.mask({"structuredContent": attached}, self.task, INFO, "get_task", True)
            self.assertNotIn("canary", json.dumps(result))
            row = masked["structuredContent"][key][0]
            self.assertEqual(ai_sealed.expand(self.task, row["name"]), "canaryName")
            if key == "workflows":
                self.assertTrue(row["route"].startswith("2 passes: [P"))
            if key == "combos":
                self.assertIs(row["models"][0]["on"], False)
                self.assertEqual(row["models"][0]["strength_model"], 0)

    def test_gallery_seals_whole_paths_and_foreign_prompt_blocks(self):
        path = "private folder/private title.avif"
        words = "positive canary, negative canary, Model: label.safetensors"
        card = {"created": None, "image": path, "parameters": words, "kept_as": {"combo": "secret.safetensors"},
                "to_change_it": f"open_workflow(workflow='{path}')"}
        for tool, data in (("get_image_info", card), ("search_images", {"images": [card]})):
            result = {"content": [{"type": "text", "text": json.dumps(data)}], "structuredContent": data}
            masked = ai_privacy.guard(result, True, self.task, INFO, tool)
            shown = masked["structuredContent"]
            self.assertEqual(shown, json.loads(masked["content"][0]["text"]))
            row = shown if tool == "get_image_info" else shown["images"][0]
            self.assertEqual(ai_sealed.expand(self.task, row), card)
            self.assertEqual(row["to_change_it"], f"open_workflow(workflow='{row['image']}')")
            self.assertTrue(row["image"].startswith("[img"))
            self.assertTrue(row["parameters"].startswith("[P"))
            self.assertTrue(row["kept_as"]["combo"].startswith("[P"))
            self.assertEqual(ai_privacy.guard(masked, True, self.task, INFO, tool)["structuredContent"], shown)

    def test_foreign_adapter_tags_with_hidden_models_keep_the_rest_of_an_open_prompt(self):
        block = "open words <lora:unmappedAlias:1>\nSteps: 24 <partial"
        data = {"image": "out.png", "created": None, "parameters": block}
        result = {"content": [{"type": "text", "text": json.dumps(data)}], "structuredContent": data}
        masked = ai_sealed.mask(result, self.task, INFO, "get_image_info", {"private_ids": [LORA]}, prompts=False)
        row = masked["structuredContent"]
        self.assertEqual(json.loads(masked["content"][0]["text"]), row)
        self.assertRegex(row["parameters"], r"^open words \[P\d+\]\nSteps: 24 \[P\d+\]$")
        self.assertEqual(ai_sealed.expand(self.task, row["parameters"]), block)

    def test_overlapping_callers_keep_every_returned_token_across_reload(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier

        gate = Barrier(4)
        def work(i):
            seals = ai_sealed.Seals(self.task)
            gate.wait(timeout=10)
            tokens = [seals.cover("shared"), seals.cover(f"private {i}"), seals.seal(f"{i}.png", "img")]
            gate.wait(timeout=10)
            seals.save()
            return tokens

        with ThreadPoolExecutor(max_workers=4) as pool:
            rows = list(pool.map(work, range(4)))
        self.assertEqual(len({row[0] for row in rows}), 1)
        with ai_tasks._lock:
            ai_tasks._tasks = None
        for i, row in enumerate(rows):
            self.assertEqual(ai_sealed.expand(self.task, row), ["shared", f"private {i}", f"{i}.png"])

    def test_a_text_is_one_token_and_comes_back(self):
        seals = ai_sealed.Seals(self.task)
        token = seals.seal("canarypos, 1girl")
        self.assertEqual(token, "[P1]")
        self.assertEqual(seals.seal("canarypos, 1girl"), token)
        self.assertEqual(seals.seal("sub/a.png", "img"), "[img1]")
        seals.save()
        self.assertEqual(ai_sealed.expand(self.task, {"prompt": "[P1], masterpiece", "image": "[img1]", "x": ["[P9]", 3]}),
                         {"prompt": "canarypos, 1girl, masterpiece", "image": "sub/a.png", "x": ["[P9]", 3]})

    def test_mask_keeps_models_numbers_and_choices(self):
        result = ai_sealed.mask(canary_result(), self.task, INFO, "get_model")
        text = json.dumps(result)
        self.assertFalse([word for word in CANARIES if word in text], text)
        nodes = result["structuredContent"]["nodes"]
        self.assertEqual(nodes[1]["settings"], {"sampler_name": "euler", "steps": 20, "control_after_generate": "fixed"},
                         "a choice, a number and the page's own setting stay")
        self.assertEqual(nodes[3]["settings"]["model"], "flux.safetensors", "a model file stays")
        self.assertRegex(nodes[0]["settings"]["text"], r"^\[P\d+\]$")
        self.assertEqual(json.loads(result["content"][0]["text"]), result["structuredContent"], "the text says the same")
        self.assertEqual(result["structuredContent"]["filled"], {"prompt": ["6"]}, "a node id is no prompt")
        combos = result["structuredContent"]["combos"]
        self.assertRegex(combos[0]["name"], r"^\[P\d+\]$", "a combo's name holds its model and prompt")
        self.assertEqual(ai_sealed.expand(self.task, {"name": combos[0]["name"]}), {"name": "Some LoRA · canarycombo, 1girl"}, "and is placed by its token")
        self.assertEqual(combos[1], {"name": "2", "base_model": "Anima"})
        flow = result["structuredContent"]["workflows"][0]
        self.assertRegex(flow["name"], r"^\[P\d+\]$", "a card's name is the user's words")
        self.assertEqual((flow["route"], result["structuredContent"]["models"][0]["in_cards"]), ("2 passes", [flow["name"]]), "one name, one token")

    def test_a_model_is_one_token_however_it_is_written(self):
        result = ai_sealed.mask(model_result(), self.task, INFO, "search_models", True)
        text = json.dumps(result, ensure_ascii=False)
        self.assertFalse([word for word in CANARIES + MODEL_CANARIES if word in text], text)
        data = result["structuredContent"]
        self.assertEqual(data["models"][0], {"model_id": "[M1]", "type": "loras", "base_model": "Anima", "trigger_words": ["[P1]"],
                                             "note_for_ai": "two-person poses", "author_weight": "0.7"}, "what it is picked by stays")
        self.assertEqual(data["models"][1], {"model_id": "[M2]", "type": "checkpoints", "base_model": "Anima"})
        self.assertEqual(data["nodes"][0]["settings"], {"lora_name": "[M1]", "strength_model": 0.7})
        self.assertEqual(data["note"], "Loaded [M1] from [M1]; an Anima LoRA.", "a one-word name stays a word in a sentence")
        self.assertEqual(data["more_names"], ["[M1]"])
        self.assertRegex(data["needs"][0], r"^\[M\d+\]$", "a file the library does not have is a token of its own")
        self.assertRegex(data["error"], r"^not in list: \[M\d+\]$", "and is not cut where a known name ends in it")
        self.assertEqual(result["content"][1]["text"], "see [M1]")
        self.assertEqual(json.loads(result["content"][0]["text"]), data)
        kept = json.dumps(ai_sealed.mask(model_result(), self.task, INFO, "search_models"))
        self.assertIn("canarylora v2.safetensors", kept, "names the user lets through stay")

    def test_a_name_of_more_words_is_its_token_however_it_is_written(self):
        said = {"content": [{"type": "text", "text": "Use canarycard pose, then CANARYLORA_V2 and Canarylora-v2; canarylora v20 is another."}],
                "structuredContent": {"model": "canarycard  POSE", "text": "Anima as anima"}, "isError": False}
        result = ai_sealed.mask(said, self.task, INFO, "get_task", True)
        self.assertEqual(result["content"][0]["text"], "Use [M1], then [M1] and [M1]; canarylora v20 is another.",
                         "any case, any spaces, underscores or hyphens; a longer word is another name")
        self.assertEqual(result["structuredContent"], {"model": "[M1]", "text": "Anima as anima"}, "a one-word name stays a word")

    def test_a_models_token_goes_back_as_the_place_takes_it(self):
        ai_sealed.mask(model_result(), self.task, INFO, "search_models", True)
        loader = os.path.join("canaryfolder", "canarylora v2.safetensors")
        self.assertEqual(ai_sealed.expand(self.task, {"model_id": "[M1]", "plan": [{"model": "[M2]"}], "items": ["[M1]"],
                                                      "values": {"lora_name": "[M1]"}, "text": "used [M1] at 0.7"}),
                         {"model_id": LORA, "plan": [{"model": "checkpoints:0:Anima.safetensors"}], "items": [LORA],
                          "values": {"lora_name": loader}, "text": "used Canarycard Pose at 0.7"})

    def test_the_user_may_let_model_names_through(self):
        self.assertTrue(ai_privacy.hides_models(), "hidden unless the user says otherwise")
        self.assertNotIn("canarylora", json.dumps(ai_privacy.guard(model_result(), True, self.task, INFO)))
        ai_privacy.set_default(True)
        ai_privacy.set_hides_models(False)
        self.assertTrue(ai_privacy.default_on(), "one setting leaves the other")
        self.assertIn("canarylora", json.dumps(ai_privacy.guard(model_result(), True, self.task, INFO)))
        ai_privacy.set_default(False)
        self.assertFalse(ai_privacy.hides_models())

    def test_no_tool_lets_a_prompt_or_a_picture_name_through(self):
        def answer(tools, name, arguments, ctx=None):
            result = canary_result(arguments)
            result["structuredContent"]["found"] = model_result()["structuredContent"]
            result["content"][0]["text"] = json.dumps(result["structuredContent"])
            return result
        with mock.patch.object(mcp_server, "call_tool", side_effect=answer), \
                mock.patch.object(mcp_server.ai_gates, "check", return_value=None), \
                mock.patch.object(mcp_server.ai_task_runs, "watch"), \
                mock.patch.object(mcp_server.ai_run_tracking, "wait_for_receipt"):
            for name in mcp_server.TOOLS:
                with self.subTest(tool=name):
                    text = json.dumps(rpc("tools/call", {"name": name, "arguments": {"task": self.task}}, name))
                    self.assertFalse([word for word in CANARIES + MODEL_CANARIES if word in text], f"{name}: {text[:300]}")
            ai_privacy.set_private(self.task, False)
            text = json.dumps(rpc("tools/call", {"name": "describe_canvas", "arguments": {"task": self.task}}, "describe_canvas"))
            self.assertIn("canarypos", text, "a task that is not private sees it all")

    def test_the_prompt_box_gives_the_ai_tokens_and_the_tool_the_texts(self):
        shown = rpc("tools/call", {"name": "show_panel", "arguments": {"task": self.task, "title": "Prompts", "blocks": [
            {"type": "prompts", "id": "p", "question": "What to draw?", "count": 2, "negative": True, "pictures": True}]}}, "show_panel")
        panel = shown["result"]["structuredContent"]["panel"]
        task, step = ai_panels._find(panel)
        self.assertIn("2.1B", step["prompt_advice"]["zh"], "the box says what suits the canvas's model")
        with self.assertRaises(ai_panels.PanelError):  # typed anywhere but the box (the card in the AI app)
            ai_panels.answer(self.task, step["id"], "p", text="canarypos")
        self.assertFalse(mcp_apps._questions(step), "the card leaves the box to Anomalous")
        extra = ai_sealed.seal_answer(self.task, ["canarypos, 1girl", "canaryecho"], "canaryneg",
                                      [{"filename": "canaryfile_00001_.png", "subfolder": "ai_inbox"}])
        ai_panels.answer(self.task, step["id"], "p", text=extra["text"], extra=extra)
        got = rpc("tools/call", {"name": "get_answers", "arguments": {"task": self.task}}, "get_answers")["result"]["structuredContent"]
        given = got["answers"][0]
        self.assertEqual((given["prompts"], given["negative"], given["pictures"]), (["[P1]", "[P2]"], "[P3]", ["[img1]"]))
        self.assertFalse([word for word in CANARIES if word in json.dumps(got)])
        seen = []
        with mock.patch.object(mcp_server, "call_tool", side_effect=lambda tools, name, arguments, ctx=None: seen.append(arguments) or canary_result(arguments)), \
                mock.patch.object(mcp_server.ai_gates, "check", return_value=None):
            result = rpc("tools/call", {"name": "set_prompt", "arguments": {"task": self.task, "prompt": "[P1], masterpiece"}}, "set_prompt")
        self.assertEqual(seen[0]["prompt"], "canarypos, 1girl, masterpiece", "the tool gets the text")
        self.assertNotIn("canary", json.dumps(result), "its echo goes back as tokens")
        record = ai_tasks.get_task(self.task)
        self.assertNotIn("canarypos", json.dumps([(s.get("summary"), s.get("text")) for s in record["steps"]]), "the record keeps tokens")

    def test_the_ais_note_keeps_its_tokens_for_the_page_to_show(self):
        ai_sealed.seal_answer(self.task, ["canarypos, 1girl"], "", [])
        rpc("tools/call", {"name": "report", "arguments": {"task": self.task, "text": "照 [P1] 画好了"}}, "report")
        note = ai_tasks.get_task(self.task)["steps"][-1]
        self.assertEqual(note["text"], "照 [P1] 画好了", "the page shows the token as its words, veiled")

    def test_what_a_private_tasks_ai_was_sent_is_kept_for_the_user_to_read(self):
        def answer(tools, name, arguments, ctx=None):
            return canary_result(arguments)
        ai_sealed.seal_answer(self.task, ["canarypos, 1girl"])
        with mock.patch.object(mcp_server, "call_tool", side_effect=answer), mock.patch.object(mcp_server.ai_gates, "check", return_value=None):
            rpc("tools/call", {"name": "set_prompt", "arguments": {"task": self.task, "prompt": "[P1], masterpiece"}}, "set_prompt")
            kept = ai_sent.calls(self.task)
            self.assertEqual([(call["tool"], call["error"], call["pictures"]) for call in kept], [("set_prompt", False, 0)])
            self.assertIn("[P1], masterpiece", kept[0]["arguments"], "what the AI wrote, tokens and all")
            self.assertFalse([word for word in CANARIES + MODEL_CANARIES if word in json.dumps(kept, ensure_ascii=False)], "as it left, not as the tool made it")
            self.assertIn("[P1]", kept[0]["text"])
            ai_privacy.set_private(self.task, False)
            rpc("tools/call", {"name": "describe_canvas", "arguments": {"task": self.task}}, "describe_canvas")
            self.assertEqual(len(ai_sent.calls(self.task)), 1, "only while the task is private")
        with mock.patch.object(ai_sent, "MAX_CALLS", 3), mock.patch.object(ai_sent, "SPARE", 2), mock.patch.object(ai_sent, "MAX_TEXT", 10):
            for at in range(8):
                ai_sent.keep(self.task, f"tool{at}", {}, {"content": [{"type": "text", "text": "x" * 25}, {"type": "image"}]})
            newest = ai_sent.calls(self.task)
            self.assertEqual([call["tool"] for call in newest], ["tool5", "tool6", "tool7"], "the newest are kept")
            self.assertEqual((newest[0]["text"], newest[0]["pictures"]), ("x" * 10 + "… (+15)", 1))
        ai_tasks.remove_task(self.task)
        self.assertEqual(ai_sent.calls(self.task), [], "gone with the task")

    def test_an_app_that_reads_the_disk_is_told_apart(self):
        self.assertEqual([ai_callers.reads_disk(name) for name in ("Claude Code", "antigravity-client", "Cursor", "Gemini", "Cherry Studio", "Claude", "", None)],
                         [True, True, True, True, False, False, False, False])

    def test_the_gist_reaches_the_ai_as_written_and_may_stand_alone(self):
        shown = rpc("tools/call", {"name": "show_panel", "arguments": {"task": self.task, "title": "Prompts", "blocks": [
            {"type": "prompts", "id": "p", "question": "What to draw?"}]}}, "show_panel")
        task, step = ai_panels._find(shown["result"]["structuredContent"]["panel"])
        with self.assertRaises(ValueError):
            ai_sealed.seal_answer(self.task, [], "", None, "  ")
        extra = ai_sealed.seal_answer(self.task, [], "", None, "red-haired girl, rainy night, car window")
        self.assertEqual((extra["prompts"], extra["gist"]), ([], "red-haired girl, rainy night, car window"))
        ai_panels.answer(self.task, step["id"], "p", text=extra["text"], extra=extra)
        got = rpc("tools/call", {"name": "get_answers", "arguments": {"task": self.task}}, "get_answers")["result"]["structuredContent"]
        self.assertEqual(got["answers"][0]["gist"], "red-haired girl, rainy night, car window")
        both = ai_sealed.seal_answer(self.task, ["canarypos, 1girl"], "", None, "a girl by a window")
        self.assertEqual((both["prompts"], both["gist"]), (["[P1]"], "a girl by a window"))
        self.assertNotIn("canarypos", json.dumps(both))
        marked = ai_sealed.seal_answer(self.task, [], "", None, "a girl in \u27e6canaryecho dress\u27e7 by a window")
        self.assertRegex(marked["gist"], r"^a girl in \[P\d+\] by a window$", "the words the user marked are a token inside it")
        self.assertEqual(ai_sealed.expand(self.task, marked["gist"]), "a girl in canaryecho dress by a window")
        left = ai_panels.leave_message(self.task, "make the \u27e6canaryneg\u27e7 bigger, \u27e6 \u27e7 please")
        self.assertRegex(left["text"], r"^make the \[P\d+\] bigger,  please$", "and in a message they leave")

    def test_the_users_changes_are_told_sealed(self):
        ai_tasks.record("test", "describe_canvas", {}, {"structuredContent": {}, "content": []}, time.time(), True, task_id=self.task)
        entry = {"id": "e1", "time": time.time(), "source": "canvas", "action": "canvas",
                 "detail": {"changes": [{"kind": "changed", "node": "Positive", "widget": "text", "before": "old words", "after": "canarypos"},
                                        {"kind": "changed", "node": "Loader", "widget": "unet_name", "before": "a.safetensors", "after": "b.safetensors"}]}}
        with mock.patch.object(ai_task_changes.activity_log, "tag"):
            step = ai_task_changes.note_activity(entry)
        self.assertNotIn("canarypos", step["text"])
        self.assertIn("a.safetensors -> b.safetensors", step["text"], "the models it may know")

    def test_start_from_route_and_saved_card_hide_models_and_card_name(self):
        from api import ai_sealed, ai_sealed_models, mcp_actions, mcp_canvas_edit, mcp_routes

        m1 = "checkpoints:0:canaryfolder/canarymain.safetensors"
        m2 = "checkpoints:0:canarydir/Nova.safetensors"
        lib = [*LIBRARY,
               {"id": m1, "name": "Canarycard Main", "file": "canarymain.safetensors"},
               {"id": m2, "name": "Nova", "file": "Nova.safetensors"}]
        by_id = {m1: ("checkpoints", 0, "C:/ckpt", "C:/ckpt/canaryfolder/canarymain.safetensors"),
                 m2: ("checkpoints", 0, "C:/ckpt", "C:/ckpt/canarydir/Nova.safetensors")}
        added = iter([
            {"block": "picture", "nodes": {"model": "1", "sampler": "5", "save": "7"}},
            {"block": "switch_midway", "nodes": {"second_model": "9", "first": "11", "second": "13", "save": "15"}},
        ])
        with mock.patch.object(ai_sealed_models, "_library", return_value=lib), \
                mock.patch.object(mcp_routes, "_resolve_model", side_effect=lambda mid: by_id[mid]), \
                mock.patch.object(mcp_routes.model_advice, "base_of", return_value="SDXL 1.0"), \
                mock.patch.object(mcp_canvas_edit, "new_workflow"), \
                mock.patch.object(mcp_canvas_edit, "add_nodes", side_effect=lambda *a, **kw: next(added)), \
                mock.patch.object(mcp_canvas_edit, "add_node"), \
                mock.patch.object(mcp_canvas_edit, "set_values"), \
                mock.patch.object(mcp_actions, "set_model"):
            mcp_routes.apply(self.task, "midway", [m1, m2], "http://127.0.0.1:8188")

        ai_panels.leave_message(self.task, 'Start from my saved workflow "\u27e6canaryflow\u27e7".\n\nPrompt: \u27e6canarypos\u27e7')
        with mock.patch.object(ai_sealed_models, "_library", return_value=lib):
            begun = rpc("tools/call", {"name": "begin_task", "arguments": {"task": self.task, "title": "private"}}, "begin_task")

        self.assertFalse(begun["result"].get("isError"), begun)

        dumped = json.dumps(begun, ensure_ascii=False)
        for secret in ("canaryfolder", "canarymain", "Canarycard", "canarydir", "Nova", "canaryflow", "canarypos"):
            self.assertNotIn(secret, dumped)
        pending = begun["result"]["structuredContent"]["user_messages"]
        route_msg = next(msg for msg in pending if msg.get("kind") == "route")
        card_msg = next(msg for msg in pending if "saved workflow" in msg.get("text", ""))
        self.assertRegex(route_msg["text"], r"\[M\d+\].*\[M\d+\]")
        self.assertRegex(card_msg["text"], r'\[P\d+\]')
        self.assertEqual(ai_sealed.expand(self.task, card_msg["text"]),
                         'Start from my saved workflow "canaryflow".\n\nPrompt: canarypos')
        self.assertEqual(ai_sealed.expand(self.task, {"models": route_msg["text"]})["models"].count("safetensors"), 2)

    def test_a_private_task_gets_its_own_skill_only(self):
        from api import ai_skills
        self.assertNotIn("privacy", ai_skills.directory())
        ctx = {"client": "test", "task": self.task}
        self.assertIn("prompts", " ".join(mcp_task_tools.get_toolbox(ctx, skill="privacy")["advice"]))
        poses = mcp_task_tools.get_toolbox(ctx, skill="poses")  # the built-in ones; and that wiring one finds its model
        self.assertIn("wave", poses["poses"])
        self.assertIn("no model search", poses["next"])
        with self.assertRaisesRegex(mcp_task_tools.ToolError, "privacy"):
            mcp_task_tools.get_toolbox(ctx, skill="prompt_pose")
        ai_privacy.set_private(self.task, False)
        with self.assertRaises(mcp_task_tools.ToolError):
            mcp_task_tools.get_toolbox(ctx, skill="privacy")
        self.assertIn("advice", mcp_task_tools.get_toolbox(ctx, skill="prompt_pose"))
        ai_privacy.set_private(self.task, True)
        self.assertEqual(mcp_task_tools.begin_task({"client": "test", "task": self.task}, "private")["privacy"], ai_privacy.NOTE)

    def test_ref_notes_and_ways_and_model_refs_follow_privacy_mode(self):
        from api import mcp_tools

        lib = [*LIBRARY, {"id": "loras:0:upscale.safetensors", "name": "upscale", "file": "upscale.safetensors"}]
        model_card = {
            "model_id": LORA, "name": "Canarycard Pose", "file": "canarylora v2.safetensors", "folder": "canaryfolder",
            "civitai_name": "Canarycard Civitai", "version": "v2", "sha256": "canarysha", "civitai_url": "https://civitai.com/models/1",
            "type": "loras", "base_model": "Anima", "note_for_ai": "character LoRA",
            "description": "canarypos author bio", "user_notes": "canaryneg user note", "trigger_words": ["canarytrigger"],
        }
        step = ai_panels.leave_message(self.task, "", [
            {"kind": "models", "id": LORA, "label": "Canarycard Pose", "note": "base \u27e6canaryecho\u27e7 in canaryfile_00001_.png"},
            {"kind": "ways", "id": "upscale", "label": "Upscale", "note": "apply after \u27e6canaryneg\u27e7 with canarylora v2.safetensors"},
        ])
        self.assertRegex(step["refs"][0]["note"], r"^base \[P\d+\] in canaryfile_00001_\.png$")
        self.assertRegex(step["refs"][1]["note"], r"^apply after \[P\d+\] with canarylora v2\.safetensors$")
        self.assertNotIn("canaryecho", json.dumps(step))

        with mock.patch.object(ai_sealed_models, "_library", return_value=lib), \
                mock.patch.object(mcp_tools, "get_model", return_value=(model_card, [])):
            got = rpc("tools/call", {"name": "get_answers", "arguments": {"task": self.task}}, "get_answers")

        self.assertFalse(got["result"].get("isError"), got)
        dumped = json.dumps(got, ensure_ascii=False)
        for secret in ("canaryecho", "canaryneg", "canarypos", "canarytrigger", "canarylora", "Canarycard", "canaryfolder", "canaryfile_00001_", "canarysha"):
            self.assertNotIn(secret, dumped)
        msg = next(item for item in got["result"]["structuredContent"]["messages"] if "refs" in item)
        refs = {ref["kind"]: ref for ref in msg["refs"]}
        self.assertEqual(refs["models"]["details"]["note_for_ai"], "character LoRA")
        self.assertRegex(refs["models"]["id"], r"^\[M\d+\]$")
        self.assertNotIn("description", refs["models"]["details"])  # its author's words and the user's notes stay home
        self.assertNotIn("user_notes", refs["models"]["details"])
        self.assertEqual(ai_sealed.expand(self.task, refs["models"]["user_note"]), "base canaryecho in canaryfile_00001_.png")
        self.assertEqual(refs["ways"]["details"]["name"], "upscale")
        self.assertEqual(refs["ways"]["details"]["call"], "add_nodes(use='upscale')")
        self.assertEqual(ai_sealed.expand(self.task, {"m": refs["ways"]["user_note"]}),
                         {"m": "apply after canaryneg with Canarycard Pose"})

    def test_handed_attached_model_in_private_task_seals_in_message_and_get_toolbox(self):
        from api import mcp_tools

        lib = [*LIBRARY]
        model_card = {
            "model_id": LORA, "name": "Canarycard Pose", "file": "canarylora v2.safetensors", "folder": "canaryfolder",
            "civitai_name": "Canarycard Civitai", "version": "v2", "sha256": "canarysha", "civitai_url": "https://civitai.com/models/1",
            "type": "loras", "base_model": "Anima", "note_for_ai": "character LoRA",
            "description": "canarypos author bio", "user_notes": "canaryneg user note", "trigger_words": ["canarytrigger"],
        }
        ai_panels.leave_message(self.task, "", [
            {"kind": "models", "id": LORA, "label": "Canarycard Pose", "attached": True, "note": "only for \u27e6canaryecho\u27e7"},
        ])
        with mock.patch.object(ai_sealed_models, "_library", return_value=lib), \
                mock.patch.object(mcp_tools, "get_model", return_value=(model_card, [])):
            got = rpc("tools/call", {"name": "get_answers", "arguments": {"task": self.task}}, "get_answers")
            toolbox = rpc("tools/call", {"name": "get_toolbox", "arguments": {"task": self.task}}, "get_toolbox")

        self.assertFalse(got["result"].get("isError"), got)
        self.assertFalse(toolbox["result"].get("isError"), toolbox)
        for reply in (got, toolbox):
            dumped = json.dumps(reply, ensure_ascii=False)
            for secret in ("canaryecho", "canaryneg", "canarypos", "canarytrigger", "canarylora", "Canarycard", "canaryfolder", "canarysha"):
                self.assertNotIn(secret, dumped)
        msg_ref = next(item for item in got["result"]["structuredContent"]["messages"] if "refs" in item)["refs"][0]
        self.assertTrue(msg_ref["handed"])
        self.assertRegex(msg_ref["id"], r"^\[M\d+\]$")
        self.assertRegex(msg_ref["user_note"], r"^only for \[P\d+\]$")
        tb_model = toolbox["result"]["structuredContent"]["models"][0]
        self.assertRegex(tb_model["model_id"], r"^\[M\d+\]$")
        self.assertNotIn("description", tb_model)


if __name__ == "__main__":
    unittest.main()
