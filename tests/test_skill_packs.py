"""The user's own cards and reference packs (api/skill_packs.py, api/skill_pack_install.py): text read from a
folder of the user's, switched, fetched a page at a time, downloaded only on request and gone without a trace.
Temporary folders and made-up archives only; the network and the Recycle Bin are stood in for."""
import asyncio
import io
import json
import os
import shutil
import sys
import tempfile
import time
import unittest
import zipfile
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1]), str(PLUGIN / "tests")]

from api import (ai_skills, ai_tasks, fit_tips, mcp_fit, mcp_task_tools, sandbox,  # noqa: E402
                 skill_pack_install as install, skill_pack_reading as reading, skill_packs as packs)
from api.mcp_tools import ToolError  # noqa: E402
from test_ai_tasks import isolate, ok  # noqa: E402

COMMIT = "a" * 40
ENTRY = {"id": "some-notes", "repo": "someone/some-notes", "branch": "main", "author": "someone", "license": "MIT", "size": 1000,
         "title": {"zh": "一些笔记", "en": "Some notes"}, "about": {"zh": "讲光", "en": "About light"}, "chapter_models": {"boxes": "moss"},
         "read": {"records": ["boxes", "not-there"], "symptoms": "light"}}
FILES = {"SKILL.md": "---\nname: notes\ndescription: >\n  about\n  light\n---\n# Notes\nRead a chapter.", "LICENSE": "MIT",
         "references/light.md": "# Light\nOne main light.", "references/boxes.md": "# Boxes\nOnly there.", "references/moss-rules.md": "# Rules\nr",
         "scripts/run.py": "raise SystemExit", "scripts/run.sh": "exit 1", "README.md": "# Hello"}


def archive(files=FILES, top="some-notes-main/", comment=COMMIT, extra=()):
    raw = io.BytesIO()
    with zipfile.ZipFile(raw, "w", zipfile.ZIP_DEFLATED) as made:
        for name, text in files.items():
            made.writestr(top + name, text)
        for info, text in extra:
            made.writestr(info, text)
        made.comment = comment.encode()
    return raw.getvalue()


class Base(unittest.TestCase):
    def setUp(self):
        isolate()
        self.user = tempfile.mkdtemp(prefix="amb_packs_")
        self.addCleanup(shutil.rmtree, self.user, True)
        self.root, self.bin, self.base = os.path.join(self.user, "skill_packs"), [], ""

        def trash(path):
            self.bin.append(os.path.basename(path))
            shutil.rmtree(path) if os.path.isdir(path) else os.remove(path)

        for patcher in (mock.patch.object(packs, "root", lambda: self.root), mock.patch.object(ai_skills, "_off_path", lambda: os.path.join(self.user, "ai_skills.json")),
                        mock.patch.object(fit_tips, "page_base", lambda: self.base), mock.patch.object(mcp_task_tools, "_canvas_model", return_value=None),
                        mock.patch.object(install, "move_to_trash", trash), mock.patch.object(install, "_listed", lambda: [ENTRY])):
            patcher.start()
            self.addCleanup(patcher.stop)

    def put(self, name, text):
        path = os.path.join(self.root, *name.split("/"))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as target:
            target.write(text if isinstance(text, bytes) else text.encode("utf-8"))

    def get_pack(self, raw=None):
        with mock.patch.object(install, "_fetch", return_value=raw or archive()):
            return install.add("pack:some-notes")

    def everything(self):
        return sorted(os.path.relpath(os.path.join(at, name), self.user).replace("\\", "/") for at, _, names in os.walk(self.user) for name in names)


class ReadingTests(Base):
    def test_a_file_put_in_the_folder_is_a_card_and_gone_with_it(self):
        self.assertEqual(ai_skills.status(), [item for item in ai_skills.status() if not item.get("kind")])
        self.put("我的光.md", "---\ntitle: 我的光\nabout: 夜景用\n---\n暖灯在右边。")
        self.assertIn("card:我的光", ai_skills.directory())
        self.assertEqual(ai_skills.get("card:我的光")["text"], "暖灯在右边。")
        ai_skills.set_on("card:我的光", False)
        self.assertNotIn("我的光", ai_skills.directory())
        with self.assertRaises(ai_skills.SkillError):
            ai_skills.get("card:我的光")
        os.remove(os.path.join(self.root, "我的光.md"))
        self.assertFalse([item for item in ai_skills.status() if item.get("kind")])
        with open(os.path.join(self.user, "ai_skills.json"), encoding="utf-8") as source:
            self.assertEqual(json.load(source), {"off": []}, "its switch is forgotten too")

    def test_what_a_card_may_look_like(self):
        self.put("plain.md", "just a line")
        self.put("head.md", "# A title\n\nWhat it is for.")
        self.put("old.md", "# 老文件\n内容".encode("gb18030"))
        self.put("made.json", json.dumps({"title": "J", "about": "a", "models": ["anima"], "text": ["one", "two"]}))
        self.put("list.json", "[1]")
        self.put("binary.md", b"\0\1\2")
        self.put("big.md", "x" * (packs.CARD_BYTES + 1))
        self.put("empty.md", "")
        self.put("run.py", "print(1)")
        self.put(".hidden.md", "no")
        found = packs.cards()
        self.assertEqual(set(found), {f"card:{name}" for name in ("plain", "head", "old", "made", "list", "binary", "big", "empty")})
        self.assertEqual((found["card:plain"]["title"]["zh"], found["card:head"]["about"]["en"]), ("plain", "What it is for."))
        self.assertEqual((found["card:old"]["title"]["zh"], found["card:made"]["text"], found["card:made"]["models"]), ("老文件", "one\ntwo", ["anima"]))
        self.assertEqual({name: item["problem"] for name, item in found.items() if item.get("problem")},
                         {"card:list": "unreadable", "card:binary": "unreadable", "card:big": "too_big", "card:empty": "empty"})
        self.assertNotIn("card:big", ai_skills.directory())
        with self.assertRaises(ai_skills.SkillError):
            ai_skills.get("card:big")

    def test_every_page_fits_and_none_of_the_text_is_lost(self):
        lines = [f"## 第 {at} 节\n" + "光影\"引号\"\\ " * 40 for at in range(60)] + ["长" * 6000, "end"]
        self.put("pack/SKILL.md", "# P")
        self.put("pack/long.md", "\n".join(lines))
        first = ai_skills.get("pack:pack/long")
        self.assertIn("sections", first)
        self.assertLessEqual(mcp_fit.size(first), mcp_fit.BUDGET)
        read, key = "", "pack:pack/long#1"
        while key:
            answer = ai_skills.get(key)
            self.assertLessEqual(mcp_fit.size(answer), mcp_fit.BUDGET)
            read += answer["text"]
            key = answer.get("next", "")[len('get_toolbox(skill="'):-2]
        self.assertEqual("".join(read.split()), "".join("".join(lines).split()))
        for page in ("0", "999"):
            with self.assertRaises(ai_skills.SkillError):
                ai_skills.get(f"pack:pack/long#{page}")

    def test_a_pack_of_hundreds_of_chapters_and_many_cards_still_fits(self):
        for at in range(300):
            self.put(f"pack/part/chapter number {at:03}.md", f"# {'标题' * 30} {at}")
        seen, key = [], "pack:pack"
        while key:
            answer = ai_skills.get(key)
            self.assertLessEqual(mcp_fit.size(answer), mcp_fit.BUDGET)
            seen += answer["chapters"]
            key = answer.get("next", "")[len('get_toolbox(skill="'):-2]
        self.assertEqual(len(seen), 300)
        for at in range(80):
            self.put(f"card {at}.md", "关于光 " * 50)
        self.assertLess(len(ai_skills.directory().encode("utf-8")), 194 + packs.LISTED_BYTES + 150)
        self.assertIn(packs.ALL, ai_skills.directory())
        self.assertLessEqual(mcp_fit.size(ai_skills.get(packs.ALL)), mcp_fit.BUDGET)

    def test_nothing_outside_the_folder_is_read(self):
        self.put("pack/SKILL.md", "# P")
        with open(os.path.join(self.user, "secret.md"), "w", encoding="utf-8") as target:
            target.write("secret")
        for name in ("card:../secret", "card:..\\secret", "pack:..", "pack:../skill_packs", "pack:pack/../../secret", "pack:pack/..\\..\\secret",
                     f"pack:pack/{self.user}/secret", "pack:pack/references/../../../secret", "pack:", "card:"):
            with self.subTest(name=name), self.assertRaises(ai_skills.SkillError):
                ai_skills.get(name)
        for name in ("card:../secret", "pack:.."):
            with self.assertRaises(ai_skills.SkillError):
                ai_skills.set_on(name, False)

    def test_a_link_out_of_the_folder_is_not_followed(self):
        outside = os.path.join(self.user, "outside")
        os.makedirs(outside)
        with open(os.path.join(outside, "secret.md"), "w", encoding="utf-8") as target:
            target.write("# secret")
        self.put("pack/SKILL.md", "# P")
        if os.name == "nt":  # a junction needs no rights on Windows
            import _winapi
            _winapi.CreateJunction(outside, os.path.join(self.root, "pack", "in"))
            _winapi.CreateJunction(outside, os.path.join(self.root, "linked"))
        else:
            os.symlink(outside, os.path.join(self.root, "pack", "in"))
            os.symlink(outside, os.path.join(self.root, "linked"))
        self.assertEqual(set(packs.packs()), {"pack:pack"})
        self.assertEqual(packs.packs()["pack:pack"]["files"], ["SKILL.md"])

    def test_text_for_another_model_is_refused_and_labelled_when_unknown(self):
        self.put("a.md", "---\nmodels: anima\n---\nquality words")
        self.put("m.md", "---\nmodels: moss\n---\nno quality words")
        self.get_pack()
        self.assertIn("not known", ai_skills.get("card:m")["only_for"])
        self.assertTrue(any("moss" in line for line in ai_skills.get("pack:some-notes")["chapters"]))
        for base, fits, other in (("Anima", "card:a", ("card:m", "pack:some-notes/boxes", "pack:some-notes/moss-rules")), ("MOSS Image", "card:m", ("card:a",)),
                                  ("Illustrious", "pack:some-notes/light", ("card:a", "card:m", "pack:some-notes/boxes"))):
            self.base = base
            ai_skills.get(fits)
            for name in other:
                with self.subTest(base=base, name=name), self.assertRaises(ai_skills.SkillError):
                    ai_skills.get(name)
        answer = ai_skills.get("pack:some-notes")
        self.assertIn("2 for moss", answer["left_out"])
        self.assertFalse(any("moss" in line for line in answer["chapters"]))

    def test_through_the_tool_it_is_a_step_of_the_task_and_never_in_a_private_one(self):
        self.put("light.md", "---\ntitle: 光\n---\nOne light.")
        self.get_pack()
        ai_tasks.record("Gemini", "describe_canvas", {}, ok({}), time.time(), True)
        task = ai_tasks.list_tasks()[0]["id"]
        ctx = {"client": "Gemini", "task": task}
        self.assertEqual(mcp_task_tools.get_toolbox(ctx, skill="card:light")["text"], "One light.")
        mcp_task_tools.get_toolbox(ctx, skill="pack:some-notes/light")
        mcp_task_tools.get_toolbox(ctx, skill="pack:some-notes/light#1")
        steps = [step["skill"] for step in ai_tasks.get_task(task)["steps"] if step["tool"] == "use_skill"]
        self.assertEqual(steps, ["card:light", "pack:some-notes/light"], "the pages of a chapter are one step")
        for name in ("card:light", "pack:some-notes", "pack:some-notes/light", "cards"):
            with self.subTest(name=name), self.assertRaises(ai_skills.SkillError):
                ai_skills.get(name, private=True)
        with self.assertRaises(ToolError):
            mcp_task_tools.get_toolbox(ctx, skill="card:none")


class InstallTests(Base):
    def test_only_text_arrives_and_nothing_is_left_after(self):
        self.assertIn("pack:some-notes", [item["name"] for item in install.offers()])
        self.assertEqual(self.get_pack(), "installed")
        self.assertEqual(self.everything(), sorted("skill_packs/some-notes/" + name for name in (
            packs.RECORD, "LICENSE", "README.md", "SKILL.md", "references/boxes.md", "references/light.md", "references/moss-rules.md")))
        self.assertNotIn("pack:some-notes", [item["name"] for item in install.offers()])
        shown = next(item for item in ai_skills.status() if item["name"] == "pack:some-notes")
        self.assertEqual((shown["author"], shown["license"], shown["version"], shown["can_update"]), ("someone", "MIT", "aaaaaaa", True))
        ai_skills.set_on("pack:some-notes", False)
        self.assertEqual(install.remove("pack:some-notes"), "removed")
        self.assertEqual((self.everything(), self.bin, os.path.exists(self.root)), (["ai_skills.json"], [], False))
        self.assertEqual(ai_skills.turned_off(), set())

    def test_what_the_user_wrote_goes_to_the_recycle_bin(self):
        self.get_pack()
        self.put("some-notes/references/mine.md", "my words")
        self.assertEqual((install.remove("pack:some-notes"), self.bin), ("trashed", ["some-notes"]))
        self.put("own/SKILL.md", "# Mine")
        self.put("card.md", "mine")
        self.assertEqual((install.remove("pack:own"), install.remove("card:card")), ("trashed", "trashed"))
        self.assertEqual((self.bin, os.path.exists(self.root)), (["some-notes", "own", "card.md"], False))
        for name in ("card:card", "card:../x", "pack:..", "pack:", "prompt_pose"):
            with self.subTest(name=name), self.assertRaises(install.InstallError):
                install.remove(name)

    def test_an_update_swaps_whole_or_leaves_what_was_there(self):
        self.get_pack()
        with mock.patch.object(install, "_fetch", return_value=archive()):
            self.assertEqual(install.update("pack:some-notes"), "current")
        newer = archive({"SKILL.md": "# New"}, comment="b" * 40)
        for broken in (b"no archive", newer[:60], archive({"run.py": "1"})):
            before = self.everything()
            with mock.patch.object(install, "_fetch", return_value=broken), self.assertRaises(install.InstallError):
                install.update("pack:some-notes")
            self.assertEqual(self.everything(), before)
        with mock.patch.object(install, "_fetch", return_value=newer), mock.patch.object(install, "_write", side_effect=OSError("disk full")), \
                self.assertRaises(install.InstallError):
            install.update("pack:some-notes")
        self.assertEqual(self.everything(), before)
        with mock.patch.object(install, "_fetch", return_value=newer):
            self.assertEqual(install.update("pack:some-notes"), "updated")
        self.assertEqual((os.listdir(self.root), self.bin, sorted(os.listdir(os.path.join(self.root, "some-notes")))), (["some-notes"], [], [packs.RECORD, "SKILL.md"]))
        self.put("some-notes/mine.md", "my words")
        with mock.patch.object(install, "_fetch", return_value=archive()), mock.patch.object(install, "move_to_trash", side_effect=OSError("no bin")), \
                self.assertRaises(install.InstallError):
            install.update("pack:some-notes")
        self.assertEqual((os.listdir(self.root), os.path.isfile(os.path.join(self.root, "some-notes", "mine.md"))), (["some-notes"], True))
        with mock.patch.object(install, "_fetch", return_value=archive()):
            install.update("pack:some-notes")
        self.assertEqual(len(self.bin), 1)

    def test_a_folder_unpacked_by_hand_is_a_pack_and_is_not_overwritten(self):
        for name, text in FILES.items():
            self.put(f"some-notes-main/some-notes-main/{name}", text)
        self.assertIn("boxes [moss only]", " ".join(ai_skills.get("pack:some-notes-main")["chapters"]))
        self.assertFalse(install.offers() and any(item["kind"] == "pack" for item in install.offers()))
        with self.assertRaises(install.InstallError):
            install.update("pack:some-notes-main")
        self.assertEqual((install.remove("pack:some-notes-main"), self.bin), ("trashed", ["some-notes-main"]))

    def test_an_archive_that_could_write_elsewhere_is_refused_whole(self):
        link = zipfile.ZipInfo("some-notes-main/link.md")
        link.external_attr = 0o120777 << 16
        names = ("../evil.md", "some-notes-main/../../evil.md", "/evil.md", "C:/evil.md", "some-notes-main\\..\\evil.md", "some-notes-main/a:b.md",
                 "some-notes-main/con.md", "some-notes-main/x./a.md", "some-notes-main/ a.md", "some-notes-main/a\n.md", "some-notes-main/SKILL.MD", "some-notes-main//a.md")
        for name in names:
            info = zipfile.ZipInfo("x")
            info.filename = name  # as it is, not made harmless by zipfile
            with self.subTest(name=name), self.assertRaises(install.InstallError) as refused:
                self.get_pack(archive(extra=[(info, "evil")]).replace(b"some-notes-main/../../evil.md", b"some-notes-main/../../evil.md"))
            self.assertEqual(refused.exception.code, "unsafe")
            self.assertEqual(self.everything(), [])
        self.get_pack(archive(extra=[(link, "../../secret.md")]))
        self.assertFalse(any(name.endswith("link.md") for name in self.everything()))

    def test_an_archive_too_big_when_unpacked_is_refused(self):
        with self.assertRaises(install.InstallError) as refused:
            self.get_pack(archive({"SKILL.md": "a" * 3_000_000}))
        self.assertEqual(refused.exception.code, "too_big")
        with mock.patch.object(install, "MAX_FILES", 3), self.assertRaises(install.InstallError):
            self.get_pack()
        self.assertEqual(self.everything(), [])

    def test_a_download_stays_on_github_and_within_its_size(self):
        for url in ("http://codeload.github.com/a", "https://evil.com/a", "https://codeload.github.com.evil.com/a", "https://u:p@codeload.github.com/a", "https://codeload.github.com:8443/a"):
            with self.subTest(url=url), self.assertRaises(install.InstallError):
                install._check_url(url)

        class Answer(io.BytesIO):
            url = "https://codeload.github.com/x"

            def geturl(self):
                return self.url

        with mock.patch.object(install, "urlopen", return_value=Answer(b"x" * 100)) as asked, mock.patch.object(install, "MAX_ARCHIVE", 50):
            with self.assertRaises(install.InstallError) as refused:
                install.add("pack:some-notes")
            self.assertEqual((refused.exception.code, asked.call_args.args[0].full_url), ("too_big", "https://codeload.github.com/someone/some-notes/zip/refs/heads/main"))
        with mock.patch.object(install, "urlopen", side_effect=TimeoutError()), self.assertRaises(install.InstallError) as refused:
            install.add("pack:some-notes")
        self.assertEqual((refused.exception.code, self.everything()), ("network", []))

    def test_looking_never_uses_the_network_and_only_what_is_offered_is_added(self):
        with mock.patch.object(install, "urlopen", side_effect=AssertionError("network")):
            install.offers(), ai_skills.status(), ai_skills.directory()
            words = {item["name"]: item["text"] for item in install.offers() if item["kind"] == "card"}
            self.assertTrue(words and all(words.values()), "a card can be read before it is added")
            for item in [item["name"] for item in install.offers() if item["kind"] == "card"]:
                self.assertEqual(install.add(item), "installed")
            self.assertEqual({item["name"]: item["text"] for item in ai_skills.status() if item.get("kind") == "card"}, words, "and after")
            for name in ("pack:other", "card:other", "pack:../x", "card:../../model_profiles"):
                with self.subTest(name=name), self.assertRaises(install.InstallError):
                    install.add(name)

    def test_the_sandbox_has_its_own_folder_and_changes_nothing(self):
        self.put("card.md", "mine")
        with mock.patch.object(sandbox, "is_on", return_value=True):
            for work, name in ((install.add, "pack:some-notes"), (install.update, "pack:some-notes"), (install.remove, "card:card")):
                with self.assertRaises(install.InstallError) as refused:
                    work(name)
                self.assertEqual(refused.exception.code, "sandbox")
        self.assertEqual(self.everything(), ["skill_packs/card.md"])
        self.assertFalse(any("skill_packs" in str(route) for route in sandbox.ALLOWED))

    def test_the_route_answers_with_both_lists_or_a_code(self):
        class Asked:
            remote, headers, transport = "127.0.0.1", {}, None

            def __init__(self, body):
                self.body = body

            async def json(self):
                return self.body

        def ask(body):
            answer = asyncio.run(install.api_change(Asked(body)))
            return answer.status, json.loads(answer.text)
        with mock.patch.object(install, "_fetch", return_value=archive()):
            status, answer = ask({"do": "add", "name": "pack:some-notes"})
        self.assertEqual((status, answer["result"]), (200, "installed"))
        self.assertIn("pack:some-notes", [item["name"] for item in answer["skills"]])
        self.assertEqual(ask({"do": "add", "name": "pack:some-notes"}), (409, {"error": "not_offered", "detail": ""}))
        for body in (None, [], {"do": "run", "name": "x"}, {"do": "add", "name": 3}):
            self.assertEqual(ask(body)[0], 400)


class ShippedTests(Base):
    """What comes with AMB: the offers are data and its own rules know no way of writing."""

    def test_the_shipped_cards_fit_a_page_and_keep_to_their_model(self):
        cards = {path.stem: packs._card(str(path), path.stem) for path in sorted(Path(install.CARDS).glob("*.md"))}
        self.assertEqual({name: card["models"] for name, card in cards.items()}, {"anima-light-3d": ["anima"], "moss-composition": ["moss"], "moss-poster": ["moss"]})
        for name, card in cards.items():
            install.add(f"card:{name}")
            answer = ai_skills.get(f"card:{name}")
            self.assertNotIn("next", answer)
            self.assertTrue(all(card[part][lang] for part in ("title", "about") for lang in ("zh", "en")))
        self.assertNotIn("画质词，不写", cards["anima-light-3d"]["text"])
        self.assertIn("不写画质词", cards["moss-poster"]["text"])

    def ask(self, **query):
        answer = asyncio.run(reading.api_read(mock.Mock(query=query)))
        return answer.status, json.loads(answer.text)

    def test_the_user_reads_a_pack_by_its_chapters_names(self):
        self.get_pack()
        status, found = self.ask(pack="pack:some-notes")
        self.assertEqual((status, found["records"], found["symptoms"]), (200, ["boxes"], "light"))
        self.assertEqual({item["name"]: item["title"] for item in found["chapters"]}["light"], "Light")
        self.assertEqual({item["name"]: item["models"] for item in found["chapters"]}["boxes"], ["MOSS-Image"])
        self.assertEqual(self.ask(pack="pack:some-notes", chapter="light"), (200, {"name": "light", "text": "# Light\nOne main light."}))
        self.put("mine/one.md", "# One\nwords")  # one the list does not know: its chapters alone
        self.assertEqual(self.ask(pack="pack:mine")[1], {"chapters": [{"name": "one", "title": "One", "models": []}], "records": [], "symptoms": ""})

    def test_nothing_but_a_packs_own_chapters_is_read(self):
        self.get_pack()
        self.put("secret.md", "# A card, not a chapter")
        self.put("some-notes/references/big.md", b"x" * (packs.CHAPTER_BYTES + 1))
        for query in ({}, {"pack": "pack:gone"}, {"pack": "card:secret"}, {"pack": "pack:.."}, {"pack": "pack:some-notes", "chapter": ""},
                      {"pack": "pack:some-notes", "chapter": "../../secret"}, {"pack": "pack:some-notes", "chapter": "references/light.md"},
                      {"pack": "pack:some-notes", "chapter": "big"}, {"pack": "pack:some-notes", "chapter": "scripts/run"}):
            with self.subTest(query):
                self.assertEqual(self.ask(**query), (404, {"error": "gone"}))

    def test_the_list_is_the_only_place_that_names_a_pack(self):
        with open(install.LIST, encoding="utf-8") as source:
            entries = json.load(source)["packs"]
        for entry in entries:
            self.assertEqual(set(entry), set(ENTRY))
            for path in [*PLUGIN.glob("api/*.py"), *PLUGIN.glob("web/modules/*.js"), PLUGIN / "api/model_profiles.json"]:
                with self.subTest(file=path.name):
                    self.assertNotIn(entry["id"], path.read_text(encoding="utf-8"))

    def test_the_wiring_facts_name_no_way_of_writing(self):
        with open(PLUGIN / "api" / "model_profiles.json", encoding="utf-8") as source:
            families = {family["family"]: family for family in json.load(source)["families"]}
        moss = families["MOSS-Image"]
        self.assertEqual([part["file"] for part in moss["parts"]], ["qwen3.5_9b", "flux2-vae"])
        self.assertNotIn("quality", " ".join(moss["notes"]).lower())
        self.assertIn("Load Anima LLLite Model", " ".join(families["Anima"]["notes"]))


if __name__ == "__main__":
    unittest.main()
