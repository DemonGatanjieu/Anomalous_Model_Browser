"""Drafts in the control library: an AI's SVG checked and drawn, boxes and the words MOSS gets, Anomalous Stage's handover,
and a draft put on the canvas."""
import base64
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from api import ai_gates, ai_privacy, draft_canvas, draft_notes, draft_routes, drafts, mcp_canvas_edit, mcp_drafts, mcp_poses, model_advice, \
    pose_presets as poses, pose_render as render, reference_blocks, sandbox, svg_check
from api.mcp_tools import ToolError

MOSS = {"TextEncodeMOSSImageEdit": {}, "LoadImage": {}, "VAEEncode": {}, "EmptyFlux2LatentImage": {}}
UMBRELLA = ('<svg viewBox="0 0 832 1216"><rect width="832" height="1216" fill="#888"/>'
            '<g id="umbrella" data-caption="a red umbrella"><circle cx="300" cy="300" r="200" fill="red"/></g></svg>')


def png(picture):
    out = io.BytesIO()
    picture.save(out, "PNG")
    return base64.b64encode(out.getvalue()).decode("ascii")


class DraftTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for name in ("user", "input", "output", "temp"):
            (self.root / name).mkdir()
            self.patch(mock.patch.object(poses.folder_paths, "get_" + name + "_directory", return_value=str(self.root / name)))
        self.patch(mock.patch.object(reference_blocks, "turned_off", return_value=set()))
        self.patch(mock.patch.object(model_advice, "_main_base", side_effect=lambda model: "Anima" if "anima" in model else ""))
        self.patch(mock.patch.object(mcp_drafts, "private", return_value=False))
        self.asked = []

    def patch(self, patcher):
        patcher.start()
        self.addCleanup(patcher.stop)

    def page(self, request, **more):
        """An open page that draws a red dot on nothing and finds each part's box."""
        self.asked.append(request)
        layer = Image.new("RGBA", (request["width"], request["height"]), (0, 0, 0, 0))
        ImageDraw.Draw(layer).ellipse([100, 100, 500, 500], fill=(255, 0, 0, 255))
        return {"png": png(layer), "boxes": {part: [.125, .1, .5, .4] for part in request["parts"]}, **more}

    def scene(self, **more):
        mask = Image.new("L", (832, 1216), 0)
        ImageDraw.Draw(mask).rectangle([400, 200, 700, 1200], fill=255)
        return {"title": "双人", "shaded": png(Image.new("RGB", (832, 1216), "#777")), "size": [832, 1216], "masks": {"tall": png(mask)}, **more}

    # The drawing itself

    def test_an_svg_keeps_its_shapes_and_loses_what_could_act(self):
        got = svg_check.check('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 200" onload="alert(1)"><script>x</script>'
                              '<image href="file:///c:/a.png"/><foreignObject/><g id="a" data-caption=" a  cup "><rect width="9" height="9" '
                              'onclick="x" fill="url(#g)" style="fill:red"/></g><path d="M0 0" fill="url(http://a/b)"/><use href="http://x"/></svg>')
        for gone in ("script", "alert", "file:", "foreignObject", "onclick", "http://a", "http://x"):
            self.assertNotIn(gone, got["svg"])
        self.assertIn('fill="url(#g)"', got["svg"])
        self.assertEqual(got["parts"], [{"id": "a", "label": "object", "caption": "a cup"}])
        self.assertTrue({"script", "image", "foreignObject", "onclick", "onload"} <= set(got["removed"]))

    def test_an_svg_that_could_grow_or_reach_out_is_refused(self):
        many = "<rect/>" * 4001
        for bad in ('<!DOCTYPE svg [<!ENTITY a "b">]><svg viewBox="0 0 9 9"/>', "<div/>", "<svg/>", "<svg", "", 5, f'<svg viewBox="0 0 9 9">{many}</svg>',
                    '<svg viewBox="0 0 9 9"><g id="a"><use href="#b"/></g><g id="b"/><use href="#a"/></svg>',
                    '<svg viewBox="0 0 9 9"><g id="a"/><g id="a"/></svg>', '<svg viewBox="0 0 9 9"><g data-caption="no id"/></svg>'):
            with self.subTest(str(bad)[:60]), self.assertRaises(svg_check.SvgError):
                svg_check.check(bad)

    def test_a_drawing_becomes_a_draft_with_the_boxes_the_page_measured(self):
        saved, picture, told = drafts.draw(UMBRELLA, self.page, "红伞")
        self.assertEqual((saved["kind"], saved["origin"], saved["boxes"], saved["title"]["zh"]), ("draft", "svg", 1, "红伞"))
        self.assertEqual((picture.size, picture.getpixel((300, 300)), picture.getpixel((5, 5))), ((832, 1216), (255, 0, 0), (255, 255, 255)), "clear is white")
        self.assertEqual(told, {"boxes": {"umbrella": [.12, .1, .5, .4]}})
        kept = poses.read(saved["id"])["draft"]
        self.assertEqual(kept["items"][0]["caption"], "a red umbrella")
        self.assertIn("umbrella", kept["svg"], "the drawing is kept, to be changed later")
        self.assertEqual(len(list((self.root / "user/anomalous/drafts").iterdir())), 1)
        again = drafts.draw(UMBRELLA, self.page)[0]
        self.assertNotEqual(again["id"], saved["id"], "never over an earlier one")

    def test_a_part_outside_the_picture_is_told_and_has_no_box(self):
        told = drafts.draw(UMBRELLA, lambda request: self.page(request, boxes={"umbrella": None}))[2]
        self.assertEqual(told, {"boxes": {}, "not_seen": ["umbrella"]})

    def test_a_page_that_draws_something_else_is_refused(self):
        for bad in (None, {}, {"png": "x"}, {"png": png(Image.new("RGBA", (9, 9)))}):
            with self.assertRaises(ValueError):
                drafts.draw(UMBRELLA, lambda request: bad)
        self.assertEqual(poses.listing("draft")["items"], [])

    # A 3D scene

    def test_a_3d_scene_arrives_whole(self):
        figure = poses.read("wave")
        answer = drafts.take_scene(self.scene(moss=self.moss(), depth=png(Image.linear_gradient("L").resize((832, 1216))),
                                              pose={"people": figure["people"], "hidden": [[] for _ in figure["people"]], "name": "x", "ratio": 1}))
        self.assertEqual((answer["boxes"], answer["masks"]), (1, ["tall"]))
        draft = poses.read(answer["draft"])
        self.assertEqual((draft["draft"]["origin"], len(draft["draft"]["items"])), ("3d", 1), "the whole view is written anew for each size")
        for got, want in zip(draft["draft"]["items"][0]["box"], [.476, .171, .837, .993]):
            self.assertAlmostEqual(got, want, 2)
        self.assertEqual((poses.kind_of(answer["depth"]), poses.kind_of(answer["pose"])), ("depth", "pose"))
        self.assertEqual(len(poses.read(answer["pose"])["people"]), len(figure["people"]))
        only = drafts.take_scene(self.scene(masks={}))
        self.assertEqual((sorted(only), only["boxes"]), (["boxes", "draft", "masks"], 0))

    def moss(self):
        return {"summary": {"canvas": "single", "caption": "Two people."}, "bbox_format": "yxyx", "bbox_coord_space": "abs_centralized", "items": [
            {"label": "character", "caption": "a tall man", "bbox": [-400, -20, 600, 280]},
            {"label": "object", "caption": draft_notes.FULL_VIEW + ": all of it", "bbox": [-608, -416, 608, 416]}]}

    def test_a_broken_handover_keeps_nothing(self):
        for bad in ({"shaded": "x"}, {"masks": {"tall": "!"}}, {"depth": "x"}, {"pose": {"people": [[1]]}}, {"size": [1, 2]}, {"moss": "nonsense"},
                    {"masks": {f"m{n}": png(Image.new("L", (9, 9))) for n in range(20)}}):
            with self.subTest(list(bad)), self.assertRaises((ValueError, KeyError, TypeError)):
                drafts.take_scene(self.scene(**bad))
        self.assertEqual([row for kind in ("draft", "depth") for row in poses.listing(kind)["items"]], [])

    def test_props_drawn_on_a_3d_scene_join_its_boxes_and_go_behind_its_people(self):
        base = drafts.take_scene(self.scene(moss=self.moss()))["draft"]
        svg = UMBRELLA.replace('id="umbrella"', 'id="umbrella" data-behind="tall"').replace('<rect width="832" height="1216" fill="#888"/>', "")
        saved = drafts.draw(svg, self.page, over=base)[0]
        self.assertIn("amb-behind-tall", self.asked[-1]["svg"])
        self.assertIn("data:image/png;base64,", self.asked[-1]["svg"])
        kept = poses.read(saved["id"])["draft"]
        self.assertEqual((kept["origin"], [one["caption"] for one in kept["items"]], sorted(kept["masks"])), ("3d", ["a tall man", "a red umbrella"], ["tall"]))
        self.assertNotIn("data:", kept["svg"], "the kept drawing holds shapes only")
        with self.assertRaisesRegex(svg_check.SvgError, "masks of tall"):
            drafts.draw(svg.replace('behind="tall"', 'behind="short"'), self.page, over=base)
        with self.assertRaisesRegex(svg_check.SvgError, 'viewBox="0 0 832 1216"'):
            drafts.draw('<svg viewBox="0 0 100 100"/>', self.page, over=base)

    # On the canvas

    def test_moss_gets_the_draft_as_reference_with_its_boxes_escaped(self):
        draft = drafts.take_scene(self.scene(moss=self.moss()))["draft"]
        built = draft_canvas.build(draft, MOSS, {"model": "moss-image.safetensors", "width": 832, "height": 1216})
        self.assertEqual((built["use"], built["width"], built["height"]), ("reference", 832, 1216))
        words = built["nodes"]["words"]["inputs"]["prompt"]
        self.assertNotRegex(words, r"(?<!\\)[{}|]", "ComfyUI's page would read bare braces as random words")
        prompt = json.loads(words.replace("\\{", "{").replace("\\}", "}").replace("\\|", "|"))
        self.assertIn("a tall man", json.dumps(prompt))
        self.assertNotIn("size", built["roles"])
        self.assertTrue((self.root / "input" / built["image"].split("/")[-1].replace(" [input]", "")).is_file())
        wide = draft_canvas.build(draft, MOSS, {"model": "moss-image.safetensors", "width": 1024, "height": 1024})
        self.assertEqual(wide["roles"]["size"], {"width": wide["width"], "height": wide["height"]})
        self.assertEqual((wide["width"], wide["height"]), (832, 1216), "the draft's own size, about as many pixels as the canvas's")
        large = draft_canvas.build(draft, MOSS, {"model": "moss-image.safetensors", "width": 1536, "height": 1536})
        self.assertAlmostEqual(large["width"] * large["height"] / 1536 ** 2, 1, 1, "the draft's shape, the canvas's pixels")
        self.assertIn("size", draft_canvas.build(draft, MOSS, {"model": "moss-image.safetensors"})["nodes"], "no size known: one of its own")

    def test_any_other_model_paints_over_the_draft(self):
        draft = drafts.draw(UMBRELLA, self.page)[0]["id"]
        line = {"model": "anima.safetensors", "width": 832, "height": 1216}
        built = draft_canvas.build(draft, MOSS, line)
        self.assertEqual((built["use"], built["roles"]["sampler"]["denoise"]), ("base", .6))
        moss = draft_canvas.build(draft, MOSS, {**line, "model": "moss.safetensors"}, "base")
        self.assertEqual(moss["roles"]["sampler"]["denoise"], .75)
        with self.assertRaisesRegex(reference_blocks.BlockError, "needs a MOSS-Image model"):
            draft_canvas.build(draft, MOSS, line, "reference")
        with mock.patch.object(reference_blocks, "turned_off", return_value={"draft_finish"}), self.assertRaisesRegex(reference_blocks.BlockError, "turned this way"):
            draft_canvas.build(draft, MOSS, line, "base")

    def test_moss_looks_at_a_draft_without_boxes_too(self):
        Image.new("RGB", (832, 1216), "teal").save(self.root / "temp" / "b.png")
        poses.save({"name": "own", "kind": "draft", "image": "b.png", "type": "temp", "title": {"zh": "草稿", "en": "Draft"}})
        line = {"model": "moss.safetensors", "width": 832, "height": 1216, "words": "a rainy evening"}
        self.assertEqual(draft_canvas.build("draft:own", MOSS, line)["use"], "reference", "painted over, its pictures come out flat")
        with mock.patch.object(reference_blocks, "turned_off", return_value={"draft_reference"}):
            self.assertEqual(draft_canvas.build("draft:own", MOSS, line)["use"], "base", "the way the user left on")

    def test_the_page_asks_which_ways_a_canvas_has(self):
        draft = drafts.draw(UMBRELLA, self.page)[0]["id"]
        with mock.patch.object(draft_routes, "node_types", return_value=MOSS):
            ask = lambda model, **more: draft_routes.block({"id": draft, "model": model, "canvas_width": 832, "canvas_height": 1216, **more})
            self.assertEqual(ask("moss.safetensors", check=True), {"uses": ["base", "reference"], "use": "reference"})
            self.assertEqual(ask("anima.safetensors", check=True), {"uses": ["base"], "use": "base"})
            self.assertEqual(ask("anima.safetensors")["block"], "draft_finish")
            with self.assertRaises(ValueError):
                draft_routes.block({"id": draft, "model": "a", "canvas_width": "9"})

    def test_a_picture_is_a_draft_too_and_covers_the_size_it_is_drawn_at(self):
        half = Image.new("RGBA", (600, 300), (0, 0, 0, 0))
        half.paste((0, 0, 255, 255), [0, 0, 300, 300])
        half.save(self.root / "temp" / "a.png")
        saved = poses.save({"name": "ps", "kind": "draft", "image": "a.png", "type": "temp", "title": {"zh": "PS 草稿", "en": "PS draft"}})
        self.assertEqual((saved["id"], saved["origin"], saved["boxes"]), ("draft:ps", "picture", 0))
        drawn = render.render("draft:ps", 512, 512)
        with Image.open(self.root / "input" / drawn["image"]) as picture:
            self.assertEqual((picture.size, picture.convert("RGB").getpixel((0, 256)), picture.convert("RGB").getpixel((511, 0))), ((512, 512), (0, 0, 255), (255, 255, 255)))

    # The AI

    def ask(self, draft_id, policy="free", near=None, **options):
        self.patch(mock.patch.object(ai_gates, "policies", return_value={"files": policy}))
        line = {"model": "moss.safetensors", "width": 832, "height": 1216, "words": "a rainy evening"}
        pages = lambda action, args, **_: self.page(args) if action == "draw_svg" else line if action == "block_model" else {
            "nodes": {}, "reaches_output": True, "asked": args}
        with mock.patch("api.mcp_actions._page", side_effect=pages), mock.patch.object(mcp_canvas_edit, "object_info", return_value=MOSS), \
                mock.patch.object(mcp_canvas_edit, "_allowed"):
            return mcp_canvas_edit.add_nodes({}, pose_id=draft_id, pose_options=options, near_node_id=near)

    def test_an_ai_draws_looks_and_places(self):
        answer, pictures = self.ask("draft:new", svg=UMBRELLA, title="红伞")
        self.assertEqual((answer["size"], answer["boxes"]["umbrella"], pictures[0]["mimeType"]), ([832, 1216], [.12, .1, .5, .4], "image/webp"))
        placed = self.ask(answer["draft"], use="reference", caption="A rainy street, two girls")
        self.assertEqual((placed["use"], placed["size"]), ("reference", [832, 1216]))
        self.assertIn(answer["draft"], json.dumps(mcp_drafts.guide(False)))
        kept = self.ask(answer["draft"], use="reference")["asked"]["nodes"]["words"]["inputs"]["prompt"]
        self.assertIn('"caption":"a rainy evening"', kept, "nothing said of the whole: the canvas's own words say it")
        self.assertEqual(draft_notes.whole_view(kept), "a rainy evening", "one draft after another keeps them")

    def test_an_ai_is_refused_where_it_should_be(self):
        draft = drafts.draw(UMBRELLA, self.page)[0]["id"]
        for draft_id, options in (("draft:new", {"svg": UMBRELLA, "use": "base"}), (draft, {"svg": UMBRELLA}), ("draft:new", {}), (draft, {"use": "magic"}),
                                  (draft, {"flip": True}), (draft, {"title": "x"}), (draft, {"width": 512}), ("draft:nope", {}), ("draft:../a", {})):
            with self.subTest(draft_id=draft_id, options=list(options)), self.assertRaises(ToolError):
                self.ask(draft_id, **options)
        with self.assertRaisesRegex(ToolError, "does not let"):
            self.ask("draft:new", policy="never", svg=UMBRELLA)
        with mock.patch.object(mcp_drafts, "private", return_value=True), self.assertRaisesRegex(ToolError, "Private"):
            self.ask(draft)
        self.assertNotIn("drafts", mcp_drafts.guide(True))

    def test_a_draft_over_the_users_own_picture_is_not_sent_out(self):
        Image.new("RGB", (832, 1216), "blue").save(self.root / "temp" / "a.png")
        poses.save({"name": "mine", "kind": "draft", "image": "a.png", "type": "temp"})
        answer, pictures = self.ask("draft:new", svg=UMBRELLA, over="draft:mine")
        self.assertEqual(pictures, [])
        self.assertIn("umbrella", answer["boxes"])
        self.assertEqual(poses.read(answer["draft"])["draft"]["origin"], "picture", "and stays the user's through later rounds")

    def test_a_question_shows_the_draft_and_waits_for_the_user(self):
        with mock.patch("api.ai_panels.show", return_value={"id": "p1"}) as show, \
                mock.patch("api.mcp_task_tools._answer_of", return_value={"answer": "伞再大一点"}):
            answer, _ = self.ask("draft:new", svg=UMBRELLA, ask="这样可以吗？")
        self.assertEqual(answer["user"], {"answer": "伞再大一点"})
        items = show.call_args[0][2]
        self.assertTrue((self.root / "temp" / items[0]["items"][0]["image"]).is_file())
        self.assertEqual(items[1]["options"][0]["label"], "就用这张")

    def test_the_guide_stays_small_and_the_sandbox_lets_the_handover_in(self):
        self.assertLess(len(json.dumps(mcp_drafts.guide(False), ensure_ascii=False).encode()), 3800)
        self.assertIn("/anomalous/drafts/import", sandbox.ALLOWED)


if __name__ == "__main__":
    unittest.main()
