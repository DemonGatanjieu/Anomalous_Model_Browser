"""One of the user's cards written again on the page and AMB's own text taken back (api/skill_card_edit.py):
what the user wrote is never lost, and the page can tell a changed card from an old one."""
import asyncio
import json
import os
import unittest
from unittest import mock

from test_skill_packs import Base, install, packs

from api import ai_skills, sandbox, skill_card_edit as edit

FIRST = "---\ntitle: 灯\nabout: 一盏灯\nmodels: moss\n---\n\n# 灯\n只放一盏灯。\n"
SECOND = FIRST.replace("只放一盏灯。", "只放一盏暖灯。")


class EditTests(Base):
    def setUp(self):
        super().setUp()
        self.shipped = os.path.join(self.user, "shipped")
        for patcher in (mock.patch.object(edit, "CARDS", self.shipped), mock.patch.object(edit, "move_to_trash", install.move_to_trash)):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.ship(FIRST)

    def ship(self, text):
        os.makedirs(self.shipped, exist_ok=True)
        with open(os.path.join(self.shipped, "lamp.md"), "wb") as target:
            target.write(text.encode("utf-8"))

    def file(self, name="lamp.md"):
        with open(os.path.join(self.root, name), "rb") as source:
            return source.read().decode("utf-8")

    def card(self, name="card:lamp"):
        return next(item for item in ai_skills.status() if item["name"] == name)

    def state(self):
        card = self.card()
        return card["state"], card["news"]

    def save(self, text, was=None, name="card:lamp"):
        return install._rewrite(lambda: edit.save(name, text, was or self.card(name)["stamp"]))

    def refused(self, work):
        with self.assertRaises(install.InstallError) as caught:
            work()
        return caught.exception.code

    def test_the_words_at_the_top_stay_and_the_ai_gets_the_new_text(self):
        install.add("card:lamp")
        self.assertEqual(self.state(), ("", False))
        self.assertEqual(self.save("# 灯\r\n两盏灯。\n\n"), "saved")
        self.assertEqual(self.file(), "---\ntitle: 灯\nabout: 一盏灯\nmodels: moss\n---\n\n# 灯\n两盏灯。\n")
        self.assertEqual(packs.get("card:lamp", set(), lambda: "MOSS Image")["text"], "# 灯\n两盏灯。")
        self.assertEqual((self.state(), self.bin), (("yours", False), []))
        self.save("# 灯\n只放一盏灯。")  # written back by hand
        self.assertEqual(self.state(), ("", False))

    def test_amb_text_comes_back_and_the_users_goes_to_the_bin(self):
        install.add("card:lamp")
        self.save("# 灯\n两盏灯。")
        self.assertEqual(install._rewrite(lambda: edit.restore("card:lamp")), "restored")
        self.assertEqual((self.file(), self.bin, self.state()), (FIRST, ["lamp.md"], ("", False)))
        self.assertEqual(install._rewrite(lambda: edit.restore("card:lamp")), "current")
        self.assertEqual(self.bin, ["lamp.md"])

    def test_a_newer_text_of_ambs_waits_and_never_covers_the_users(self):
        install.add("card:lamp")
        self.ship(SECOND)
        self.assertEqual((self.state(), self.file()), (("newer", False), FIRST))
        self.assertEqual(install._rewrite(lambda: edit.restore("card:lamp")), "updated")
        self.assertEqual((self.file(), self.bin, self.state()), (SECOND, [], ("", False)), "an untouched copy is no word of the user's")
        self.save("# 灯\n三盏灯。")
        self.ship(FIRST)
        self.assertEqual(self.state(), ("yours", True))
        self.assertIn("三盏灯", self.file())

    def test_a_copy_from_before_it_was_written_down_only_differs(self):
        self.put("lamp.md", FIRST.replace("一盏灯。", "旧灯。").replace("\n", "\r\n"))
        self.assertEqual(self.state(), ("differs", False))
        self.save("# 灯\n我的灯。")
        self.assertEqual(self.state(), ("yours", False), "changed here: that much is known")
        self.assertEqual(install._rewrite(lambda: edit.restore("card:lamp")), "restored")
        self.assertEqual(self.bin, ["lamp.md"])
        self.put("lamp.md", FIRST.replace("\n", "\r\n"))
        self.assertEqual(self.state(), ("", False), "line ends are no change")

    def test_a_failure_leaves_the_card_as_it_was(self):
        install.add("card:lamp")
        was = self.card()["stamp"]
        self.save("# 灯\n两盏灯。")
        kept = self.file()
        self.assertEqual(self.refused(lambda: self.save("# 灯\n四盏灯。", was)), "changed", "written elsewhere meanwhile")
        self.assertEqual(self.refused(lambda: self.save(" \n")), "no_words")
        self.assertEqual(self.refused(lambda: self.save("字" * packs.CARD_BYTES)), "too_long")
        self.assertEqual(self.refused(lambda: install._rewrite(lambda: edit.save("card:none", "x", "y"))), "gone")
        with mock.patch.object(edit.os, "replace", side_effect=OSError("full")):
            self.assertEqual(self.refused(lambda: self.save("# 灯\n五盏灯。")), "write")
        with mock.patch.object(edit, "move_to_trash", side_effect=OSError("no bin")):
            self.assertEqual(self.refused(lambda: edit_restore()), "write")
        with mock.patch.object(edit, "move_to_trash"):
            self.assertEqual(self.refused(lambda: edit_restore()), "in_use")
        with mock.patch.object(sandbox, "is_on", return_value=True):
            self.assertEqual(self.refused(lambda: edit_restore()), "sandbox")
        self.assertEqual((self.file(), self.bin), (kept, []))
        self.assertEqual(sorted(os.listdir(self.root)), [edit.NOTES, "lamp.md"], "no half-written file stays")

    def test_the_users_own_cards_of_any_kind(self):
        self.put("mine.md", "第一行\n第二行\n")
        self.assertEqual((self.card("card:mine")["state"], self.refused(lambda: edit_restore("card:mine"))), ("", "not_offered"))
        self.save("---\n这不是说明\n---\n正文", name="card:mine")
        self.assertEqual(self.card("card:mine")["text"], "---\n这不是说明\n---\n正文", "nothing of it is taken for the words at the top")
        self.put("box.json", json.dumps({"title": {"zh": "框"}, "models": ["moss"], "text": ["a", "b"], "more": 1}))
        self.save("c\nd", name="card:box")
        self.assertEqual(json.loads(self.file("box.json")), {"title": {"zh": "框"}, "models": ["moss"], "text": ["c", "d"], "more": 1})
        self.assertFalse(os.path.exists(os.path.join(self.root, edit.NOTES)), "nothing to write down about cards that are not AMB's")

    def test_nothing_is_left_after_the_card_is_gone(self):
        install.add("card:lamp")
        self.save("# 灯\n两盏灯。")
        install.remove("card:lamp")
        self.assertEqual((self.bin, os.path.exists(self.root)), (["lamp.md"], False))

    def test_the_route(self):
        install.add("card:lamp")

        def post(**body):
            request = mock.AsyncMock()
            request.json.return_value = body
            return asyncio.run(install.api_change(request))

        answer = json.loads(post(do="save", name="card:lamp", text="# 灯\n两盏灯。", was=self.card()["stamp"]).text)
        self.assertEqual((answer["result"], answer["skills"][-1]["state"]), ("saved", "yours"))
        self.assertEqual(json.loads(post(do="save", name="card:lamp", text=5, was="").text)["error"], "no_words")
        self.assertEqual(json.loads(post(do="restore", name="card:lamp").text)["result"], "restored")


def edit_restore(name="card:lamp"):
    return install._rewrite(lambda: edit.restore(name))


if __name__ == "__main__":
    unittest.main()
