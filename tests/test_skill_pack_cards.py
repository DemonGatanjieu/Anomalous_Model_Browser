"""A reference pack cut into cards (api/skill_pack_cards.py): where it is cut, which group a card is in, what an AI finds
by a few words, and the user's own look into it (api/skill_pack_reading.py). Made-up packs in temporary folders."""
import asyncio
import json
import os
import unittest
from unittest import mock

from test_skill_packs import ENTRY, Base

from api import (ai_skills, mcp_fit, skill_pack_cards as cards, skill_pack_install as install,  # noqa: E402
                 skill_pack_reading as reading, skill_packs as packs)

RULES = """# Rules
Before the first.

## Group one
### G10 Ten（12 号实测，2026-11-06）
ten <!-- a note to self -->

#### What came out
1.05

```
## not a heading
```

---

## G2 Two (first (inner) try 3)
two
### 结论
so
### G2 补：more
more
### A plain part
plain
"""
FILES = {"SKILL.md": "# Notes\n## About it\nHow the notes came to be, hands.", "references/rules.md": RULES,
         "references/fix.md": "# What went wrong\n## 手画坏了\n手指多了就逐只写。\n## 光太平\n写清光从哪来，手别挡住。",
         "references/moss-light.md": "# 光\n## 逆光\n背后一盏灯。", "references/new.md": "# New\n## 雨夜\n路面反光。"}
SAID = {"groups": [{"id": "fix", "title": {"zh": "画坏了", "en": "Went wrong"}}, {"id": "light", "title": {"zh": "光影", "en": "Light"}},
                   {"id": "other", "title": {"zh": "没分类", "en": "Not sorted"}}, {"id": "about", "title": {"zh": "关于", "en": "About"}, "ai": False}],
        "cards": {"SKILL": {"About it": ["about", ""]}, "fix": {"手画坏了": ["fix", "多了手指"], "光太平": ["light", "没有立体感", "照抄会变黑白"]},
                  "rules": {"G10": ["fix", "数到十"], "G2 Two (first (inner) try 3)": ["fix", ""]}, "moss-light": {"逆光": ["light", "太阳在背后"]}}}


class CardsTests(Base):
    def setUp(self):
        super().setUp()
        data = os.path.join(self.user, "data")
        os.makedirs(data)
        with open(os.path.join(data, "notes.json"), "w", encoding="utf-8") as target:
            json.dump(SAID, target)
        for patcher in (mock.patch.object(cards, "DATA", data), mock.patch.object(install, "_listed", lambda: [{**ENTRY, "cards": "notes.json"}])):
            patcher.start()
            self.addCleanup(patcher.stop)

    def pack(self, name="some-notes", files=FILES):
        for file, text in files.items():
            self.put(f"{name}/{file}", text)
        return f"pack:{name}"

    def test_where_a_chapter_is_cut(self):
        _, found = cards.split(self.pack())
        rules = [card for card in found if card["chapter"] == "rules"]
        self.assertEqual([(card["number"], card["title"], card["tried"]) for card in rules], [
            ("", "Rules", ""), ("G10", "Ten", "12 号实测，2026-11-06"), ("G2", "Two", "first (inner) try 3"), ("G2", "补：more", ""), ("", "A plain part", "")])
        self.assertTrue(rules[1]["text"].startswith("ten") and rules[1]["text"].endswith("## not a heading\n```"), rules[1]["text"])
        self.assertNotIn("a note to self", rules[1]["text"])
        self.assertEqual([card["text"] for card in rules[2:]], ["two\n### 结论\nso", "more", "plain"])
        self.assertEqual(len({card["id"] for card in found}), len(found))

    def test_a_long_section_is_cut_at_its_own_headings_and_nothing_is_lost(self):
        long = "字" * 700
        _, found = cards.split(self.pack("mine", {"a.md": f"# A\n## 大\n开头\n### 一\n{long}\n### 二\n{long}\n## 小\n### 三\n短"}))
        self.assertEqual([(card["title"], card["over"]) for card in found], [("大", ""), ("一", "大"), ("二", "大"), ("小", "")])
        self.assertEqual("".join(card["text"] for card in found).count("字"), 1400)

    def test_groups_come_from_the_data_and_a_new_card_waits_in_its_own(self):
        groups, found = cards.split(self.pack())
        self.assertEqual({card["title"]: (card["group"], card["when"]) for card in found if card["chapter"] in ("SKILL", "fix", "new")},
                         {"About it": ("about", ""), "手画坏了": ("fix", "多了手指"), "光太平": ("light", "没有立体感"), "雨夜": ("other", "")})
        self.assertEqual([group["id"] for group in groups if not group["ai"]], ["about"])
        self.assertEqual(list(dict.fromkeys(card["chapter"] for card in found)), ["SKILL", "fix", "rules", "moss-light", "new"], "in the data's order, what it does not know last")
        groups, found = cards.split(self.pack("mine", {"one.md": "# One\nwords", "two.md": "# Two\n## a\nb"}))  # one AMB knows nothing of
        self.assertEqual(([group["title"]["en"] for group in groups], [card["group"] for card in found]), (["One", "Two"], ["one", "two"]))
        self.assertIsNone(cards.split("pack:gone"))

    def test_an_ai_finds_a_card_by_what_went_wrong(self):
        key = self.pack()
        start = ai_skills.get(key)
        self.assertEqual([line.partition(" ")[0] for line in start["groups"]], ["fix", "light", "other"])
        found = ai_skills.get(f"{key}:手画坏了 怎么办")
        self.assertEqual((found["first"], found["text"]), ("fix@1", "手指多了就逐只写。"))
        self.assertIn("手画坏了（多了手指）", found["cards"][0])
        self.assertEqual(ai_skills.get(f"{key}/fix@1")["text"], found["text"])
        self.assertTrue(ai_skills.get(f"{key}/G10")["text"].startswith("ten"))
        self.assertIn("G10: Ten（数到十）", ai_skills.get(f"{key}:fix")["text"])
        self.assertIn("G10: Ten", ai_skills.get(f"{key}:画坏了")["text"], "a group by its Chinese name")
        self.assertIn("雨夜", ai_skills.get(f"{key}:路面")["cards"][0], "one not sorted yet is found too")
        self.assertIn("Chinese words", ai_skills.get(f"{key}:ten")["how"])
        for name in (f"{key}:hands", f"{key}:zzz", f"{key}/G99", f"{key}/fix@9", f"{key}/../secret", "pack:gone:手"):
            with self.subTest(name), self.assertRaises(ai_skills.SkillError):  # what is about the pack itself is no answer
                ai_skills.get(name)
        ai_skills.set_on(key, False)
        with self.assertRaises(ai_skills.SkillError):
            ai_skills.get(f"{key}:手")

    def test_a_note_by_amb_comes_first_and_as_its_own(self):
        key = self.pack()
        text = "AMB's note, not the author's: 照抄会变黑白\n\n写清光从哪来，手别挡住。"
        self.assertEqual(ai_skills.get(f"{key}/fix@2")["text"], text)
        found = ai_skills.get(f"{key}:变成黑白了")
        self.assertEqual((found["first"], found["text"]), ("fix@2", text), "found by what the note says too")
        self.assertEqual(self.ask(pack=key, card="fix@2")[1], {"id": "fix@2", "text": "写清光从哪来，手别挡住。", "note": "照抄会变黑白"})

    def test_cards_for_another_model_are_left_out_and_said(self):
        key = self.pack()
        self.assertIn("[moss only]", ai_skills.get(f"{key}:逆光")["cards"][0])
        self.base = "Anima"
        self.assertIn("1 for moss", ai_skills.get(key)["left_out"])
        self.assertNotIn("逆光", json.dumps(ai_skills.get(f"{key}:light"), ensure_ascii=False))
        with self.assertRaises(ai_skills.SkillError):
            ai_skills.get(f"{key}/moss-light@1")
        self.base = "MOSS Image"
        self.assertNotIn("left_out", ai_skills.get(key))
        self.assertEqual(ai_skills.get(f"{key}/moss-light@1")["text"], "背后一盏灯。")

    def test_every_answer_fits_however_much_there_is(self):
        body = "\n".join(f"## 手 {at} {'长标题' * 30}\n{'手指' * 500}" for at in range(120))
        key = self.pack("mine", {f"{name}.md": f"# {name}\n{body}" for name in ("a", "b", "c")})
        for name in (key, f"{key}:手指", f"{key}:a", f"{key}:a#2", f"{key}/a@3", f"{key}:{'手' * 3000}"):
            with self.subTest(name[:40]):
                self.assertLessEqual(mcp_fit.size(ai_skills.get(name)), mcp_fit.BUDGET)

    def test_the_panel_says_how_many_there_are(self):
        key = self.pack()
        self.assertEqual(next(item for item in ai_skills.status() if item["name"] == key)["cards"], len(cards.split(key)[1]) - 1)

    def ask(self, **query):
        answer = asyncio.run(reading.api_read(mock.Mock(query=query)))
        return answer.status, json.loads(answer.text)

    def test_the_user_looks_through_the_same_cards(self):
        key = self.pack()
        status, found = self.ask(pack=key)
        self.assertEqual((status, [group["id"] for group in found["groups"]], found["chapters"]["fix"]), (200, ["fix", "light", "other", "about"], "What went wrong"))
        light = next(card for card in found["cards"] if card["title"] == "逆光")
        self.assertEqual((light["models"], light["when"], "text" in light), (["MOSS-Image"], "太阳在背后", False))
        self.assertEqual(self.ask(pack=key, card=light["id"]), (200, {"id": light["id"], "text": "背后一盏灯。", "note": ""}))
        self.assertEqual(self.ask(pack=key, find="手画坏了")[1]["found"][0], "fix@1")
        self.assertEqual(self.ask(pack=key, find="zzzz"), (200, {"found": []}))

    def seen(self, **query):
        answer = asyncio.run(reading.api_seen(mock.Mock(query=query)))
        return answer.status, json.loads(answer.text)

    def test_what_a_step_says_was_read_is_shown_to_the_user(self):
        key = self.pack()
        self.put("light.md", "---\ntitle: 光\nabout: 一盏灯\nmodels: moss\n---\nOne light.")
        status, card = self.seen(name="card:light")
        self.assertEqual((status, card["kind"], card["title"]["zh"], card["models"], card["text"], card["switch"], card["on"]),
                         (200, "card", "光", ["MOSS-Image"], "One light.", "card:light", True))
        self.assertAlmostEqual(card["changed"], os.path.getmtime(os.path.join(self.root, "light.md")))
        ai_skills.set_on("card:light", False)
        self.assertEqual((self.seen(name="card:light")[1]["on"], self.seen(name="card:light")[1]["text"]), (False, "One light."), "one turned off can still be looked at")
        part = self.seen(name=f"{key}/G10")[1]
        self.assertEqual((part["kind"], part["switch"], part["text"]), ("part", key, cards.one(key, "G10")["text"]))
        self.assertIn("手画坏了", self.seen(name=f"{key}/fix")[1]["text"])
        self.assertEqual([(found["kind"], found["text"]) for found in (self.seen(name=key)[1], self.seen(name=f"{key}:手 坏")[1])], [("pack", "")] * 2)
        advice = self.seen(name="prompt_pose", form="small", model="K", billions="2.1")[1]
        self.assertEqual(advice["text"].split("\n\n"), ai_skills.get("prompt_pose", {"name": "Anima/K.safetensors", "params": 2_100_000_000})["advice"])
        for name in ("", "card:none", "pack:none", f"{key}/none", "card:../ai_skills", f"{key}/../light", "../x", "prompt_pose/x"):
            with self.subTest(name=name):
                self.assertEqual(self.seen(name=name), (404, {"error": "gone"}))

    def test_a_search_is_a_step_with_the_card_whose_text_came_with_it(self):
        key = self.pack()
        answer = ai_skills.get(f"{key}:手 坏")
        name, title = packs.read_of(answer)
        self.assertEqual(name, f"{key}/{answer['first']}")
        self.assertTrue(title["zh"].endswith("手画坏了"), title)
        self.assertEqual(reading.seen(name)["text"], answer["text"])
        self.assertEqual(packs.read_of(ai_skills.get(key))[0], key)

    def test_nothing_but_a_packs_own_cards_is_read(self):
        key = self.pack()
        self.put("secret.md", "# A card, not a pack")
        for query in ({}, {"pack": "pack:gone"}, {"pack": "pack:gone", "find": "手"}, {"pack": "card:secret"}, {"pack": "pack:.."}, {"pack": key, "card": ""},
                      {"pack": key, "card": "../../secret"}, {"pack": key, "card": "references/fix.md"}, {"pack": key, "card": "fix"}):
            with self.subTest(query):
                self.assertEqual(self.ask(**query), (404, {"error": "gone"}))


class ShippedTests(unittest.TestCase):
    def test_what_amb_says_of_a_packs_cards_is_whole(self):
        with open(install.LIST, encoding="utf-8") as source:
            entries = json.load(source)["packs"]
        for entry in entries:
            with open(os.path.join(cards.DATA, entry["cards"]), encoding="utf-8") as source:
                data = json.load(source)
            groups = {group["id"]: group for group in data["groups"]}
            self.assertIn(cards.OTHER, groups)
            for group in groups.values():
                self.assertTrue(group["title"]["zh"] and group["title"]["en"])
            for chapter, said in data["cards"].items():
                for name, (group, when, *note) in said.items():
                    with self.subTest(chapter=chapter, card=name):
                        self.assertIn(group, groups)
                        self.assertEqual(bool(when), groups[group].get("ai", True), "every card an AI may get says when to read it")
                        self.assertLessEqual(len(when), 40)
                        self.assertTrue(len(note) <= 1 and all(0 < len(words) <= 200 for words in note))


if __name__ == "__main__":
    unittest.main()
