"""The wires a user draws by hand (api/wire_habits.py) and what they do to Tab's order (api/next_nodes.py). No ComfyUI, no page."""
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import next_nodes, sandbox, wire_habits  # noqa: E402


def node(gives=(), takes=()):
    return type("Node", (), {"RETURN_TYPES": tuple(gives), "INPUT_TYPES": classmethod(lambda cls: {"required": {name: (kind,) for name, kind in takes}})})


def wire(start="VAEDecode", kind="IMAGE", end="Blur", name="image", **more):
    return {"from": start, "kind": kind, "to": end, "input": name, **more}


class WireHabits(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name, "anomalous", "wire_habits.json")
        broken = type("Broken", (), {"RETURN_TYPES": ("IMAGE",), "INPUT_TYPES": classmethod(lambda cls: 1 / 0)})
        self.known = {"VAEDecode": node(["IMAGE"]), "Blur": node(["IMAGE"], [("image", "IMAGE")]), "SaveImage": node([], [("images", "IMAGE")]), "Text": node(["STRING"]),
                      "Encode": node(["CONDITIONING"], [("text", "STRING"), ("clip", "CLIP")]), "Batch": node(["IMAGE"], [("image1", "IMAGE"), ("images", "COMFY_AUTOGROW_V3")]),
                      "Switch": node(["COMFY_MATCHTYPE_V3"], [("on", "*")]), "Load": node(["IMAGE"], [("file", ["a.png", "b.png"])]), "Broken": broken}
        for patch in (mock.patch.object(sandbox, "real_user_directory", return_value=folder.name), mock.patch.object(sandbox, "_on", [False]),
                      mock.patch.object(next_nodes, "own", return_value=next_nodes.Counts()),
                      mock.patch.dict(sys.modules, {"nodes": types.SimpleNamespace(NODE_CLASS_MAPPINGS=self.known)})):
            patch.start()
            self.addCleanup(patch.stop)

    def after(self, templates=(), own=(), fresh=()):
        counts = [next_nodes.Counts([frozenset([("VAEDecode", "IMAGE", *item)]) for item in table]) for table in (own, templates)]
        rows = next_nodes.after("VAEDecode", ["IMAGE"], *counts, next_nodes.drawn(wire_habits.checked(list(fresh)))).get("IMAGE", [])
        return [(row["node"], row["own"]) for row in rows]

    def test_only_what_installed_nodes_declare_is_kept(self):
        self.assertEqual(wire_habits.remember([
            wire(), wire(end="Batch", name="image7"), wire(end="Batch", name="images.image0"), wire("Text", "STRING", "Encode", "text", box=True), wire("Switch"),
            wire(end="my own title"), wire(name="a sentence the user wrote"), wire(kind="silver hair"), wire("Load", "IMAGE", "Encode", "clip"), wire(end="Broken"),
            wire(kind="*"), wire(end="Switch", name="on"), wire("Switch", "silver hair", "Switch", "on"), "no wire", {"from": 1}, wire(end=None)]), 6)
        self.assertEqual(json.loads(self.file.read_text("utf-8")), {"version": 1, "wires": [
            ["VAEDecode", "IMAGE", "Blur", "image", False, 0.729], ["VAEDecode", "IMAGE", "Batch", "image7", False, 0.81], ["VAEDecode", "IMAGE", "Batch", "images.image0", False, 0.9],
            ["Text", "STRING", "Encode", "text", True, 1], ["Switch", "IMAGE", "Blur", "image", False, 1], ["VAEDecode", "IMAGE", "Switch", "on", False, 1]]})

    def test_twice_by_hand_leads_what_templates_do_and_once_does_not(self):
        templates = [("SaveImage", "images")] * 300
        self.assertEqual(self.after(templates), [("SaveImage", 0)])
        self.assertEqual(self.after(templates, fresh=[wire()]), [("SaveImage", 0), ("Blur", 0)])
        wire_habits.remember([wire()])
        self.assertEqual(self.after(templates), [("SaveImage", 0), ("Blur", 0)])
        self.assertEqual(self.after(templates, fresh=[wire()]), [("Blur", 2), ("SaveImage", 0)])  # before the second is kept
        wire_habits.remember([wire()])
        self.assertEqual(self.after(templates), [("Blur", 2), ("SaveImage", 0)])

    def test_what_only_a_few_templates_do_is_left_out_unless_the_user_does_it(self):
        self.known.update({name: node(["MODEL"], [("model", "MODEL")]) for name in ("Loader", "Other", "Sampler", "Lora", "FindFaces", "Shift")})
        flow = lambda start, end, times: [frozenset([(start, "MODEL", end, "model")])] * times
        theirs = next_nodes.Counts([*flow("Loader", "Lora", 24), *flow("Loader", "Sampler", 17), *flow("Loader", "FindFaces", 8), *flow("Loader", "Shift", 8),
                                    *flow("Other", "Sampler", 170), *flow("Other", "Shift", 60)])
        said = lambda mine=(), hand=(): [row["node"] for row in next_nodes.after("Loader", ["MODEL"], next_nodes.Counts(mine), theirs, next_nodes.drawn(wire_habits.checked(list(hand))))["MODEL"]]
        self.assertEqual(said(), ["Lora", "Sampler", "Shift"])  # as often after this loader as FindFaces, but common elsewhere
        self.assertIn("FindFaces", said(mine=flow("Loader", "FindFaces", 1)))
        self.assertIn("FindFaces", said(hand=[wire("Loader", "MODEL", "FindFaces", "model")]))
        # Where it is what one does there, it is no rarity.
        only = next_nodes.Counts([*flow("Loader", "FindFaces", 6), *flow("Loader", "Sampler", 3), *flow("Other", "Sampler", 500)])
        self.assertIn("FindFaces", [row["node"] for row in next_nodes.after("Loader", ["MODEL"], next_nodes.Counts(), only)["MODEL"]])

    def test_a_long_habit_stands_until_a_new_one_has_lasted_and_an_old_trial_fades(self):
        templates, own, long = ([("SaveImage", "images")] * times for times in (300, 1, 40))
        for _ in range(3):
            wire_habits.remember([wire()])
        self.assertEqual([kind for kind, _own in self.after(templates, own)], ["Blur", "SaveImage"])
        self.assertEqual([kind for kind, _own in self.after(templates, long)], ["SaveImage", "Blur"])
        for _ in range(12):
            wire_habits.remember([wire()])
        self.assertEqual(wire_habits.read()["VAEDecode", "IMAGE", "Blur", "image", False], wire_habits.MOST)
        for _ in range(8):
            wire_habits.remember([wire(end="SaveImage", name="images")])
        self.assertEqual([kind for kind, _own in self.after()], ["SaveImage", "Blur"])
        for _ in range(40):
            wire_habits.remember([wire(end="SaveImage", name="images")])
        self.assertEqual(list(wire_habits.read()), [("VAEDecode", "IMAGE", "SaveImage", "images", False)])

    def test_a_broken_file_starts_anew_and_the_rows_have_a_limit(self):
        self.file.parent.mkdir()
        for text in ("{", "[]", "null", '{"wires": 3}', '{"wires": [["a"], [1, 2, 3, 4, false, 1], ["a", "b", "c", "d", false, NaN], ["a", "b", "c", "d", false, 99]]}', "[" * 5000):
            self.file.write_text(text, encoding="utf-8")
            self.assertEqual(wire_habits.read(), {})
            self.assertEqual(self.after([("SaveImage", "images")]), [("SaveImage", 0)])
        self.file.write_text("{", encoding="utf-8")
        self.assertEqual(wire_habits.remember([wire()]), 1)
        self.assertEqual(len(wire_habits.read()), 1)
        with mock.patch.object(wire_habits, "MAX_WIRES", 2):
            wire_habits.remember([wire(), wire("Text", "STRING", "Encode", "text"), wire("Blur", "IMAGE", "SaveImage", "images")])
            self.assertEqual([row[0] for row in wire_habits.read()], ["Text", "Blur"])  # the longest unused goes

    def test_a_wire_into_a_box_is_said_for_its_socket_only(self):
        wire_habits.remember([wire("Text", "STRING", "Encode", "text", box=True)] * 2)
        self.assertEqual(next_nodes.after("Text", ["STRING"], next_nodes.Counts(), next_nodes.Counts(), next_nodes.drawn()), {})
        with mock.patch.object(next_nodes, "official", return_value=next_nodes.Counts()), mock.patch.object(next_nodes, "_combos", return_value=[]):
            self.assertEqual(next_nodes.port("Text", "STRING")["after"], {"STRING": [{"node": "Encode", "inputs": ["text"], "own": 2}]})
            said = next_nodes.port("Encode", "STRING", "text")
        self.assertEqual(said["before"], [{"node": "Text", "type": "STRING", "own": 2}])
        self.assertNotIn("after", said)


class Sockets(unittest.TestCase):
    """What is said of one socket, with templates and combos."""

    def test_the_combos_for_a_socket_wait_for_its_wire_or_give_one(self):
        known = {"Lora": node(["MODEL"], [("model", "MODEL")]), "Loader": node(["MODEL"]), "KSampler": node(["LATENT"], [("model", "MODEL")])}
        structures = {"line": {"nodes": [{"type": "Lora"}], "open": [{"type": "MODEL"}]}, "free": {"nodes": [{"type": "Loader"}, {"type": "NotHere"}, None], "open": []},
                      "picture": {"nodes": [{"type": "KSampler"}], "open": [{"type": "LATENT"}]}}
        templates = next_nodes.Counts([frozenset([("Loader", "MODEL", "KSampler", "model"), ("Loader", "MODEL", "Lora", "model"), ("Lora", "MODEL", "KSampler", "model")])])
        with mock.patch.dict(sys.modules, {"nodes": types.SimpleNamespace(NODE_CLASS_MAPPINGS=known)}), \
                mock.patch.object(next_nodes, "own", return_value=next_nodes.Counts()), mock.patch.object(next_nodes, "official", return_value=templates), \
                mock.patch.object(next_nodes.wire_habits, "read", return_value={}), \
                mock.patch.object(next_nodes, "_combos", side_effect=lambda fits: [name for name, structure in structures.items() if fits(structure)]):
            out, into = next_nodes.port("Loader", "MODEL"), next_nodes.port("KSampler", "MODEL", "model")
        self.assertEqual(({row["node"] for row in out["after"]["MODEL"]}, out["combos"]), ({"KSampler", "Lora"}, ["line"]))
        # A node in between is a source like any other here: the user asks for this one wire.
        self.assertEqual(({row["node"] for row in into["before"]}, into["combos"]), ({"Loader", "Lora"}, ["line", "free"]))
        self.assertEqual(into["needs"]["Lora"]["model"], [{"node": "Loader", "type": "MODEL"}])


if __name__ == "__main__":
    unittest.main()
