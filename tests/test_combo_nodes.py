"""Combos as Current node reads them (api/notebooks.py): a structure's nodes by type with what their slots hold now,
a plain combo's prompt on a text box, nothing for another type."""
import sys
import unittest
from pathlib import Path

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api.engine_combo_lookup import _references  # noqa: E402
from api.mcp_combo_view import combo_view  # noqa: E402
from api.notebooks import _card, _combo_nodes, _filed  # noqa: E402

STRUCTURED = {"kind": "nodes", "values": {"s1": "a lake", "s2": "blurry", "s3": "m.safetensors"}, "structure": {
    "nodes": [{"key": "n1", "type": "CLIPTextEncode", "title": "", "widgets": [["text", "old words"]]},
              {"key": "n2", "type": "CLIPTextEncode", "title": "Bad", "widgets": [["text", "old bad"]]},
              {"key": "n3", "type": "KSampler", "widgets": [["steps", 20], ["cfg", 5]]},
              {"key": "n4", "type": "Power Lora Loader (rgthree)", "widgets": [["PowerLoraLoaderHeaderWidget", {}]]}],
    "slots": [{"id": "s1", "node": "n1", "widget": "text", "kind": "text", "role": "positive"},
              {"id": "s2", "node": "n2", "widget": "text", "kind": "text", "role": "negative"},
              {"id": "s3", "node": "n4", "widget": "lora_1", "kind": "model", "field": "lora"}]}}


def original_fields(data, kind):
    return [{k: v for k, v in node.items() if k != "context"} for node in _combo_nodes(data, kind)]


class ComboNodesTests(unittest.TestCase):
    def test_card_lists_model_roles_beyond_the_preview(self):
        slots = [{"kind": "model", "id": str(i), "folder": folder}
                 for i, folder in enumerate(["loras", "loras", "vae", "checkpoints", "loras"])]
        data = {"kind": "nodes", "structure": {"slots": slots}, "values": dict(zip(
            map(str, range(5)), ["a", "b", "v", "sub/main", "None"])), "covers": {"0": "a.webp", "3": "main.webm"}}
        card = _card({"name": "a", "filename": "a.json", "data": data})["card"]
        self.assertEqual((card["main_path"], card["cover"], card["lora_count"]), ("sub/main", "main.webm", 2))
        self.assertEqual(len(card["models"]), 3)
        self.assertEqual(card["model_refs"][-1], ("checkpoints", "sub/main"))

    def test_card_counts_fixed_models_and_skips_linked_widgets(self):
        nodes = [{"key": "n1", "type": "CheckpointLoaderSimple", "widgets": [["ckpt_name", "base"]]},
                 {"key": "n2", "type": "LoraLoader", "widgets": [["lora_name", "wired"]]}]
        structure = {"slots": [], "nodes": nodes, "links": [{"to": "n2", "toName": "lora_name"}]}
        card = _card({"name": "a", "filename": "a.json", "data": {"kind": "nodes", "structure": structure}})["card"]
        self.assertEqual(card["main_path"], "base")
        self.assertEqual(card["model_refs"], [("checkpoints", "base")])
        self.assertEqual(card["lora_count"], 0)

    def test_a_card_says_what_it_is_of_and_its_note(self):
        card = lambda data: _card({"name": "a", "filename": "a.json", "data": data})["card"]
        kept = card({"about": "character", "note": "\nThe umbrella is red.\nMore", "cover_image": {"filename": "a.png"}})
        self.assertEqual((kept["about"], kept["note"], kept["cover_image"]), ("character", "The umbrella is red.", {"filename": "a.png"}))
        older = card({"mainModel": {"filename": "m.safetensors"}, "about": "nonsense", "note": 3})
        self.assertEqual((older["about"], "note" in older, "cover_image" in older), ("", False, False))

    def test_what_the_page_changes_on_a_card_is_checked(self):
        self.assertEqual(_filed({"about": "style", "name": "x"}), {"about": "style"})
        for wrong in ({}, {"about": "pose"}, {"cover_image": {"filename": "a.png"}}, {"cover_data": "data:image/webp;base64,AAAA"}):
            with self.assertRaises(ValueError):
                _filed(wrong)

    def test_an_ai_reads_what_a_card_is_of(self):
        view, _ = combo_view({"name": "a", "data": {"about": "scene", "note": "At night.", "promptEn": "street"}})
        self.assertEqual((view["card_of"], view["note"]), ("scene", "At night."))
        self.assertNotIn("card_of", combo_view({"name": "a", "data": {"promptEn": "street"}})[0])

    def test_an_ai_reads_what_the_user_wrote_down(self):
        ref = {"id": "sit_01", "kind": "pose", "name": "sitting"}
        data = {"about": "character", "bio": "Shy.", "note": "older", "ecosystem": "MOSS", "promptEn": "1girl",
                "loras": [{"filename": "girl.safetensors", "strength": 0.8, "note": " not over 0.85 "}, {"filename": "b.safetensors", "note": 3}],
                "poses": [{"id": "1", "name": "sit", "control_ref": ref}, {"id": "2", "name": "run", "control_ref": {"id": 1}}],
                "styles": [{"id": "3", "name": "oil", "note": "low cfg", "loras": [{"filename": "oil.safetensors", "note": "0.5"}]}]}
        view, _ = combo_view({"name": "a", "data": data})
        self.assertEqual((view["note"], view["made_for"], view["model_notes"]), ("Shy.", "MOSS", {"girl.safetensors": "not over 0.85"}))
        self.assertEqual([pose.get("control") for pose in view["poses"]], [ref, None])
        self.assertEqual((view["looks"][0]["note"], view["looks"][0]["model_notes"]), ("low cfg", {"oil.safetensors": "0.5"}))
        card = _card({"name": "a", "filename": "a.json", "data": data})["card"]
        self.assertEqual((card["note"], card["ecosystem"], card["lora_count"]), ("Shy.", "MOSS", 2))
        group = {"kind": "nodes", "about": "style", "values": {"l": "ink\\wash.safetensors", "p": "ink"}, "model_notes": {"ink/wash.safetensors": " 0.6 at most ", "gone.safetensors": "x", "ink": " "},
                 "structure": {"nodes": [{"key": "a", "type": "LoraLoader"}], "slots": [{"id": "l", "node": "a", "widget": "lora_name", "kind": "model", "folder": "loras"}]}}
        self.assertEqual(combo_view({"name": "a", "data": group})[0]["model_notes"], {"wash.safetensors": "0.6 at most"}, "of the models in it now")
        self.assertNotIn("model_notes", combo_view({"name": "a", "data": {**group, "model_notes": "x"}})[0])
        broken = {"about": "character", "bio": ["x"], "ecosystem": 4, "loras": "x", "poses": [{"name": "a", "control_ref": "x"}]}
        self.assertEqual({"note", "made_for", "model_notes"} & set(combo_view({"name": "a", "data": {**broken, "loras": []}})[0]), set())

    def test_the_models_of_an_outfit_and_a_style_count_as_the_cards(self):
        coat = {"type": "loras", "subfolder": "wear", "filename": "coat.safetensors"}
        data = {"about": "character", "promptEn": "1girl", "loras": [], "outfits": [{"id": "1", "name": "coat", "loras": [coat, "x", {}]}, "x"],
                "styles": [{"id": "2", "name": "oil", "loras": "x", "mainModel": {"type": "checkpoints", "filename": "paint.safetensors"}}]}
        card = _card({"name": "a", "filename": "a.json", "data": data})["card"]
        self.assertEqual(card["model_refs"], [("loras", "wear/coat.safetensors"), ("checkpoints", "paint.safetensors")])
        self.assertEqual([(ref.folder, ref.rel) for ref in _references(data)], card["model_refs"])
        view, _ = combo_view({"name": "a", "data": data})
        self.assertEqual((view["outfits"][0]["models"], view["looks"][0]["models"]), (["coat.safetensors"], ["paint.safetensors"]))

    def test_card_shows_the_pose_picture_it_loads(self):
        def kind(nodes, slots=(), values=None):
            data = {"kind": "nodes", "structure": {"nodes": nodes, "slots": list(slots)}, "values": values or {}}
            return _card({"name": "a", "filename": "a.json", "data": data})["card"]
        pose = kind([{"key": "n1", "type": "LoadImage", "widgets": [["image", "amb_pose_1a2b.png"]]},
                     {"key": "n2", "type": "ControlNetLoader", "widgets": [["control_net_name", "c.safetensors"]]}])
        self.assertEqual(pose["pose_image"], "amb_pose_1a2b.png")
        depth = kind([{"key": "n1", "type": "LoadImage", "widgets": [["image", "amb_depth_1a2b.png"]]}])
        self.assertEqual(depth["pose_image"], "amb_depth_1a2b.png")
        self.assertEqual(kind([{"key": "n1", "type": "LoadImage", "widgets": [["image", "photo.png"]]}])["pose_image"], "")

    def test_a_structure_gives_its_nodes_with_what_the_slots_hold_now(self):
        self.assertEqual(original_fields(STRUCTURED, "CLIPTextEncode"), [
            {"title": "", "role": "positive", "values": {"text": "a lake"}},
            {"title": "Bad", "role": "negative", "values": {"text": "blurry"}}])
        self.assertEqual(original_fields(STRUCTURED, "KSampler"), [{"title": "", "role": "", "values": {"steps": 20, "cfg": 5}}])

    def test_a_row_slot_is_no_box_of_the_node(self):
        self.assertEqual(_combo_nodes(STRUCTURED, "Power Lora Loader (rgthree)")[0]["values"], {"PowerLoraLoaderHeaderWidget": {}})

    def test_a_plain_combo_has_only_its_prompt(self):
        plain = {"promptEn": " a lake ", "mainModel": {}}
        self.assertEqual(original_fields(plain, "CLIPTextEncode"), [{"title": "", "role": "positive", "values": {"text": "a lake"}}])
        self.assertEqual(_combo_nodes(plain, "KSampler"), [])
        self.assertEqual(_combo_nodes({"promptEn": ""}, "CLIPTextEncode"), [])

    def test_a_node_type_it_does_not_hold(self):
        self.assertEqual(_combo_nodes(STRUCTURED, "VAEDecode"), [])


if __name__ == "__main__":
    unittest.main()
