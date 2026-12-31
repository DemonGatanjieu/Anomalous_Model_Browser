"""What usually comes next to a node (api/next_nodes.py): counted from the user's workflows and ComfyUI's templates,
made here in a temporary folder. No ComfyUI, no page."""
import asyncio
import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import next_nodes, reference_blocks  # noqa: E402

SOCKETS = {"KSampler": ["model", "positive", "negative", "latent_image"], "VAEDecode": ["samples", "vae"], "SaveImage": ["images"],
           "PreviewImage": ["images"], "LoraLoader": ["model", "clip"], "CreateVideo": ["images"], "OldNode": ["images"], "PaidNode": ["images"]}


def workflow(*links, values=None):
    """A saved workflow of `links` "From.TYPE>To.input"; each type one node, `values` its boxes."""
    nodes, out = {}, []
    for number, link in enumerate(links):
        (start, kind), (end, name) = (part.split(".") for part in link.split(">"))
        for kind_of in (start, end):
            nodes.setdefault(kind_of, {"id": len(nodes) + 1, "type": kind_of, "widgets_values": (values or {}).get(kind_of, []),
                                       "inputs": [{"name": item, "link": None} for item in SOCKETS.get(kind_of, [])]})
        target = SOCKETS[end].index(name)
        nodes[end]["inputs"][target]["link"] = number
        out.append([number, nodes[start]["id"], 0, nodes[end]["id"], target, kind])
    return {"nodes": list(nodes.values()), "links": out}


PICTURE = ("UNETLoader.MODEL>KSampler.model", "EmptyLatentImage.LATENT>KSampler.latent_image", "KSampler.LATENT>VAEDecode.samples",
           "VAELoader.VAE>VAEDecode.vae", "VAEDecode.IMAGE>SaveImage.images")


class NextNodes(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.amb, self.comfy = Path(folder.name, "amb"), Path(folder.name, "comfy")
        self.amb.mkdir()
        self.comfy.mkdir()
        known = {kind: type(kind, (), {}) for kind in (*SOCKETS, "UNETLoader", "VAELoader", "EmptyLatentImage")}
        known["OldNode"].DEPRECATED = known["PaidNode"].API_NODE = True
        for patch in (mock.patch.object(next_nodes, "get_recipes_dir", return_value=str(self.amb)),
                      mock.patch.object(next_nodes, "_comfy_workflows_dir", return_value=str(self.comfy)),
                      mock.patch.dict(next_nodes._own, clear=True),
                      mock.patch.dict(sys.modules, {"nodes": types.SimpleNamespace(NODE_CLASS_MAPPINGS=known)})):
            patch.start()
            self.addCleanup(patch.stop)

    def save(self, where, name, data):
        Path(where, name).write_text(json.dumps(data), encoding="utf-8")

    def following(self, node, kind, theirs=()):
        rows = next_nodes.after(node, [kind], next_nodes.own(), next_nodes.Counts([next_nodes.wires(item) for item in theirs]))
        return [(row["node"], row["own"]) for row in rows.get(kind, [])]

    def test_the_users_habit_leads_and_templates_fill_in(self):
        self.save(self.comfy, "mine.json", workflow(*PICTURE[:-1], "VAEDecode.IMAGE>PreviewImage.images"))
        self.save(self.amb, "kept.json", {"name": "AMB's own file", "workflow": workflow("LoadImage.IMAGE>PreviewImage.images", "VAEDecode.IMAGE>PreviewImage.images")})
        theirs = [workflow(*PICTURE), workflow("VAEDecode.IMAGE>CreateVideo.images")] * 20
        self.assertEqual(self.following("VAEDecode", "IMAGE", theirs), [("PreviewImage", 2), ("CreateVideo", 0), ("SaveImage", 0)])

    def test_a_workflow_kept_twice_counts_once(self):
        for where, name in ((self.comfy, "a.json"), (self.amb, "b.json")):
            self.save(where, name, workflow(*PICTURE))
        self.assertEqual(self.following("VAEDecode", "IMAGE"), [("SaveImage", 1)])

    def test_what_is_not_here_costs_money_or_is_old_is_left_out(self):
        for number, name in enumerate(("OldNode", "PaidNode", "NotHere")):
            SOCKETS.setdefault(name, ["images"])
            self.save(self.comfy, f"{number}.json", workflow(f"VAEDecode.IMAGE>{name}.images"))
        self.assertEqual(self.following("VAEDecode", "IMAGE"), [])

    def test_a_node_nobody_used_gets_what_its_type_usually_feeds(self):
        self.assertEqual(self.following("SomePackNode", "LATENT", [workflow(*PICTURE)]), [("KSampler", 0), ("VAEDecode", 0)])

    def test_files_are_read_again_when_they_change_and_bad_ones_teach_nothing(self):
        Path(self.comfy, "broken.json").write_text("{", encoding="utf-8")
        Path(self.comfy, "list.json").write_text("[1, 2]", encoding="utf-8")
        self.save(self.comfy, "odd.json", {"nodes": [None, {"id": 1}], "links": [[1], None, [1, 1, 0, 9, 0, "IMAGE"]]})
        self.save(self.comfy, "a.json", workflow("VAEDecode.IMAGE>SaveImage.images"))
        self.assertEqual(self.following("VAEDecode", "IMAGE"), [("SaveImage", 1)])
        with mock.patch.object(next_nodes, "read_workflow", side_effect=AssertionError("read again")):
            self.assertEqual(self.following("VAEDecode", "IMAGE"), [("SaveImage", 1)])
        self.save(self.comfy, "a.json", workflow("VAEDecode.IMAGE>PreviewImage.images", "KSampler.LATENT>VAEDecode.samples"))
        os.utime(Path(self.comfy, "a.json"), ns=(1, 1))
        self.assertEqual(self.following("VAEDecode", "IMAGE"), [("PreviewImage", 1)])
        os.remove(Path(self.comfy, "a.json"))
        self.assertEqual(self.following("VAEDecode", "IMAGE"), [])

    def test_a_file_too_large_is_left_alone(self):
        self.save(self.comfy, "a.json", workflow(*PICTURE))
        with mock.patch.object(next_nodes, "MAX_FILE", 50):
            self.assertEqual(self.following("VAEDecode", "IMAGE"), [])

    def combo(self, name, when, waits=(), **data):
        """A combo of the user's, kept at `when`, that waits for wires of the types `waits`."""
        structure = {"nodes": [{"key": "a", "type": "LoraLoader"}], "links": [], "slots": [], "open": [{"node": "a", "name": "x", "type": kind} for kind in waits]}
        self.save(self.amb, f"{name}.json", {})
        os.utime(self.amb / f"{name}.json", (when, when))
        return {"filename": f"{name}.json", "name": name, "data": {"kind": "nodes", "structure": structure, "values": {"s1": name}, **data}}

    def combos(self, notes, *ask):
        with mock.patch.object(next_nodes, "_list_notebooks", return_value=notes), \
                mock.patch.object(next_nodes, "get_notebooks_dir", return_value=str(self.amb)):
            return next_nodes.combos(*ask) if ask else next_nodes.start()

    def test_the_users_combos_that_fit_a_wire_newest_first(self):
        notes = [self.combo("old", 100, ["MODEL"]), self.combo("new", 200, ["MODEL", "CLIP"]), self.combo("picture", 300, ["IMAGE"]),
                 self.combo("free", 50), self.combo("her", 400, ["MODEL"], about="character"),
                 {"filename": "gone.json", "name": "gone", "data": self.combo("x", 1)["data"]},
                 {"filename": "words.json", "name": "words", "data": {"promptEn": "sea"}}]
        found = self.combos(notes, {"MODEL"})
        self.assertEqual([combo["name"] for combo in found], ["new", "old", "free"])
        self.assertEqual(found[0]["values"], {"s1": "new"})
        with mock.patch.object(next_nodes, "MAX_COMBOS", 1):
            self.assertEqual([combo["name"] for combo in self.combos(notes, {"MODEL"})], ["new"])

    def test_every_node_has_an_english_name_its_type_where_it_was_given_none(self):
        sys.modules["nodes"].NODE_DISPLAY_NAME_MAPPINGS = {"KSampler": "KSampler", "VAEDecode": "VAE Decode", "SaveImage": None}
        said = json.loads(asyncio.run(next_nodes.api_next_nodes(types.SimpleNamespace(query={"names": "1"}))).body)
        self.assertEqual([said[kind] for kind in ("KSampler", "VAEDecode", "SaveImage", "EmptyLatentImage")], ["KSampler", "VAE Decode", "SaveImage", "EmptyLatentImage"])
        self.assertEqual(set(said), set(sys.modules["nodes"].NODE_CLASS_MAPPINGS))

    def test_an_empty_place_gets_what_the_user_begins_with(self):
        self.save(self.comfy, "one.json", workflow(*PICTURE, values={"UNETLoader": ["moss.safetensors", "default"]}))
        said = self.combos([self.combo("whole", 10), self.combo("part", 20, ["MODEL"])])
        self.assertEqual(said["start"], [{"node": "UNETLoader", "own": 1}])
        self.assertEqual(said["set"]["UNETLoader"], ["moss.safetensors", "default"])
        self.assertEqual([combo["name"] for combo in said["combos"]], ["whole"])

    def test_a_missing_input_is_fed_from_where_the_thing_begins(self):
        data = workflow("UNETLoader.MODEL>LoraLoader.model", "LoraLoader.MODEL>KSampler.model", *PICTURE[1:])
        counts = next_nodes.Counts([next_nodes.wires(data), next_nodes.wires(workflow(*PICTURE))])
        needs = next_nodes.needs(["KSampler", "VAEDecode"], next_nodes.Counts([]), counts)
        self.assertEqual(needs["KSampler"]["model"], [{"node": "UNETLoader", "type": "MODEL"}])  # not the LoRA in between
        self.assertEqual(needs["VAEDecode"]["vae"], [{"node": "VAELoader", "type": "VAE"}])
        self.assertIn("UNETLoader", needs)

    def test_a_loader_comes_as_it_was_last_used_with_this_model(self):
        for when, name, model, vae in ((3, "new", "xl.safetensors", "xl_vae"), (2, "mid", "moss.safetensors", "flux2_vae"), (1, "old", "moss.safetensors", "old_vae")):
            self.save(self.comfy, f"{name}.json", workflow(*PICTURE, values={"UNETLoader": [model, "default"], "VAELoader": [vae], "EmptyLatentImage": [when, 1, 1]}))
            os.utime(Path(self.comfy, f"{name}.json"), (when, when))
        next_nodes.own()
        kinds = ["VAELoader", "EmptyLatentImage", "KSampler"]
        self.assertEqual(next_nodes.used_settings(kinds, "moss.safetensors"), {"VAELoader": ["flux2_vae"], "EmptyLatentImage": [2, 1, 1]})
        self.assertEqual(next_nodes.used_settings(kinds), {"VAELoader": ["xl_vae"], "EmptyLatentImage": [3, 1, 1]})
        # A model never used before: no VAE is named for it, a size still is.
        self.assertEqual(next_nodes.used_settings(kinds, "other.safetensors"), {"EmptyLatentImage": [3, 1, 1]})

    def test_a_piece_says_what_it_lacks_and_a_doubtful_model_gets_no_controlnet(self):
        errors = {"upscale": reference_blocks.MissingModel("none"), "control_pose": reference_blocks.MissingPack("none", ["comfyui_controlnet_aux"]),
                  "control_depth": reference_blocks.BlockError("turned off")}
        with mock.patch.object(reference_blocks, "build", side_effect=lambda name, *rest: (_ for _ in ()).throw(errors[name])), \
                mock.patch.object(reference_blocks, "node_types", return_value=set()), \
                mock.patch.object(next_nodes.pose_wiring, "loader_base", return_value="SDXL 1.0") as base:
            self.assertEqual([(row["name"], row["lacks"]) for row in next_nodes.pieces("a", "UNETLoader")],
                             [("upscale", "model"), ("control_pose", ["comfyui_controlnet_aux"])])
            base.return_value = ""
            self.assertEqual([row["name"] for row in next_nodes.pieces("a", "UNETLoader")], ["upscale"])

    def test_the_picture_of_a_piece_stays_the_users(self):
        built = {"nodes": {"reference": {"class_type": "LoadImage", "inputs": {"image": "$picture"}}, "pose": {"class_type": "X", "inputs": {"image": ["reference", 0]}}}, "roles": {}}
        with mock.patch.object(reference_blocks, "build", return_value=built), mock.patch.object(reference_blocks, "node_types", return_value=set()), \
                mock.patch.object(next_nodes.pose_wiring, "loader_base", return_value="SDXL 1.0"):
            piece, = next_nodes.pieces("a", "CheckpointLoaderSimple", ["control_pose"])
        self.assertEqual(piece["nodes"]["reference"]["inputs"], {})
        self.assertEqual(piece["nodes"]["pose"]["inputs"], {"image": ["reference", 0]})


if __name__ == "__main__":
    unittest.main()
