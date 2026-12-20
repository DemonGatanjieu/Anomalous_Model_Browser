"""Combos as Current node reads them (api/notebooks.py): a structure's nodes by type with what their slots hold now,
a plain combo's prompt on a text box, nothing for another type."""
import sys
import unittest
from pathlib import Path

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api.notebooks import _card, _combo_nodes  # noqa: E402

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

    def test_card_files_a_combo_by_what_it_holds(self):
        def kind(nodes, slots=(), values=None):
            data = {"kind": "nodes", "structure": {"nodes": nodes, "slots": list(slots)}, "values": values or {}}
            return _card({"name": "a", "filename": "a.json", "data": data})["card"]
        pose = kind([{"key": "n1", "type": "LoadImage", "widgets": [["image", "amb_pose_1a2b.png"]]},
                     {"key": "n2", "type": "ControlNetLoader", "widgets": [["control_net_name", "c.safetensors"]]}])
        self.assertEqual((pose["combo_kind"], pose["pose_image"]), ("pose", "amb_pose_1a2b.png"))
        depth = kind([{"key": "n1", "type": "LoadImage", "widgets": [["image", "amb_depth_1a2b.png"]]}])
        self.assertEqual((depth["combo_kind"], depth["pose_image"]), ("control", "amb_depth_1a2b.png"))
        picture = [{"key": "n1", "type": "LoadImage", "widgets": [["image", "photo.png"]]}]
        self.assertEqual(kind(picture + [{"key": "n2", "type": "ControlNetApplyAdvanced"}])["combo_kind"], "control")
        self.assertEqual(kind(picture)["combo_kind"], "other")
        main = [{"key": "n1", "type": "CheckpointLoaderSimple", "widgets": [["ckpt_name", "base"]]}]
        self.assertEqual(kind(main)["combo_kind"], "main")
        loras = kind([{"key": "n1", "type": "LoraLoader"}], [{"id": "s1", "kind": "model", "folder": "loras"}], {"s1": "x"})
        self.assertEqual((loras["combo_kind"], loras["pose_image"]), ("lora", ""))
        plain = lambda data: _card({"name": "p", "filename": "p.json", "data": data})["card"]["combo_kind"]
        self.assertEqual(plain({"mainModel": {"filename": "m.safetensors"}, "loras": [{"filename": "l"}]}), "main")
        self.assertEqual(plain({"mainModel": None, "loras": [{"filename": "l"}]}), "lora")
        self.assertEqual(plain({"promptEn": "a lake"}), "other")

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
