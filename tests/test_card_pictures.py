"""The Characters page on disk: a card's own copies of its pictures (api/card_pictures.py), kept while a card has them and in the
Recycle Bin after (api/notebooks.py), and how the page, Home and an AI see such a card."""
import base64
import io
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest import mock

from PIL import Image

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import ai_toolbox_catalog, card_pictures, notebooks, shelf  # noqa: E402
from api.mcp_combo_view import combo_view  # noqa: E402
from api.trash import TrashUnavailable  # noqa: E402


class CardPictureTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name).resolve()
        self.cards, self.output = root / "cards", root / "output"
        (self.output / "day").mkdir(parents=True)
        self.cards.mkdir()
        (self.cards / ".legacy_imported.json").write_text("{}", encoding="utf-8")
        self.binned = []
        for target, name, value in ((notebooks, "get_notebooks_dir", lambda: str(self.cards)), (card_pictures.folder_paths, "get_output_directory", lambda: str(self.output)),
                                    (card_pictures, "move_to_trash", self.bin), (notebooks, "move_to_trash", self.bin)):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def bin(self, *paths):
        for path in map(Path, paths):
            self.binned.append(path.name)
            path.unlink()

    def drawn(self, name, colour, size=(40, 60), **how):
        Image.new("RGB", size, colour).save(self.output / name, **how)
        return card_pictures.keep(str(self.cards), {"image": {"filename": name, "subfolder": ""}})

    @property
    def kept(self):
        return sorted(path.name for path in (self.cards / "pictures").glob("*")) if (self.cards / "pictures").is_dir() else []

    async def post(self, handler, payload):
        async def body():
            return payload
        response = await handler(SimpleNamespace(json=body))
        return response.status, json.loads(response.text)

    def test_a_copy_outlives_the_gallery_and_carries_no_workflow(self):
        info = Image.Exif()
        info[0x010E] = "a workflow"
        name = self.drawn("a.png", "red", (3200, 1600), exif=info)
        self.assertRegex(name, card_pictures.NAME)
        (self.output / "a.png").unlink()
        with Image.open(card_pictures.path_of(str(self.cards), name)) as copy:
            self.assertEqual((copy.format, copy.size, dict(copy.getexif())), ("WEBP", (1600, 800), {}))
        self.assertEqual((self.drawn("again.png", "red", (3200, 1600)), self.kept), (name, [name]), "the same picture is kept once")

    def test_a_file_of_the_users_comes_as_data(self):
        made = io.BytesIO()
        Image.new("RGBA", (8, 8), (0, 0, 0, 0)).save(made, "PNG")
        name = card_pictures.keep(str(self.cards), {"data": "data:image/png;base64," + base64.b64encode(made.getvalue()).decode()})
        with Image.open(card_pictures.path_of(str(self.cards), name)) as copy:
            self.assertEqual(copy.mode, "RGBA")

    async def test_what_is_no_picture_of_output_is_refused(self):
        (self.output / "note.png").write_bytes(b"not a picture")
        for wanted in ({}, {"data": "https://x/a.png"}, {"data": "data:image/png;base64,AAAA"}, {"image": {"filename": "note.png"}}, {"image": {"filename": "../cards/.legacy_imported.json"}}, []):
            self.assertEqual((await self.post(notebooks.api_keep_card_picture, wanted))[0], 400, wanted)
        self.assertEqual((await self.post(notebooks.api_keep_card_picture, {"image": {"filename": "gone.png"}}))[0], 404)
        self.assertEqual(self.kept, [])
        for name in ("../.legacy_imported.json", "a.webp", "", None, "A" * 24 + ".webp"):
            self.assertEqual(card_pictures.path_of(str(self.cards), name), "")
            self.assertEqual((await notebooks.api_card_picture(SimpleNamespace(query={"name": name}))).status, 404)

    async def test_pictures_go_with_the_last_card_that_has_them(self):
        red, blue, green = (self.drawn(f"{colour}.png", colour) for colour in ("red", "blue", "green"))
        her = {"about": "character", "cover_pic": red, "refs": [blue], "outfits": [{"id": "1", "name": "coat", "pic": green}]}
        self.assertEqual(card_pictures.names_in({**her, "poses": "x", "styles": [None, {"pic": "../a"}]}), {red, blue, green})
        for name, data in (("her", her), ("street", {"about": "scene", "cover_pic": blue})):
            self.assertEqual((await self.post(notebooks.api_save_notebook, {"filename": name, "data": data}))[0], 200)
        await self.post(notebooks.api_save_notebook, {"filename": "her", "data": {**her, "refs": [], "outfits": []}})
        self.assertEqual((self.binned, len(self.kept)), ([green], 2), "the street still has the blue one")
        self.assertEqual((await self.post(notebooks.api_delete_notebook, {"filename": "street.json"}))[0], 200)
        self.assertEqual((self.binned, self.kept), ([green, "street.json", blue], [red]))

    async def test_without_a_recycle_bin_the_pictures_stay(self):
        red = self.drawn("red.png", "red")
        await self.post(notebooks.api_save_notebook, {"filename": "her", "data": {"cover_pic": red}})
        with mock.patch.object(card_pictures, "move_to_trash", side_effect=TrashUnavailable("none")):
            self.assertEqual((await self.post(notebooks.api_save_notebook, {"filename": "her", "data": {}}))[0], 200)
        self.assertEqual(self.kept, [red])

    async def test_a_new_cover_is_the_cards_own_copy(self):
        red, blue = self.drawn("red.png", "red"), self.drawn("blue.png", "blue")
        await self.post(notebooks.api_save_notebook, {"filename": "her", "data": {"promptEn": "1girl", "cover_pic": red, "cover_data": "data:image/webp;base64,AAAA"}})
        cover = {"type": "output", "filename": "blue.png", "subfolder": ""}
        self.assertEqual((await self.post(notebooks.api_save_notebook, {"action": "file", "filename": "her.json", "cover_pic": blue, "cover_image": cover}))[0], 200)
        saved = json.loads((self.cards / "her.json").read_text(encoding="utf-8"))
        self.assertEqual((saved["promptEn"], saved["cover_pic"], saved["cover_image"], saved["cover_data"], self.kept), ("1girl", blue, cover, "", [blue]))
        self.assertEqual((await self.post(notebooks.api_save_notebook, {"action": "file", "filename": "her.json", "cover_pic": red}))[0], 400, "gone")

    async def test_how_a_card_is_seen(self):
        red = self.drawn("red.png", "red")
        her = {"about": "character", "cover_pic": red, "promptEn": "1girl", "outfits": [{"id": "1", "name": "coat", "words": "long coat"}, {"id": "2", "name": "水手服"}, "x"],
               "styles": [{"id": "3", "name": "ink", "loras": []}]}
        await self.post(notebooks.api_save_notebook, {"filename": "her", "data": her})
        await self.post(notebooks.api_save_notebook, {"filename": "ink", "data": {"about": "style"}})
        await self.post(notebooks.api_save_notebook, {"filename": "set", "data": {"about": "other"}})
        card = notebooks._card({"name": "her", "filename": "her.json", "data": her})["card"]
        self.assertEqual((card["cover_pic"], card["outfits"], card.get("poses"), card["styles"]), (red, 2, None, 1))
        found = shelf.KINDS["cast"]()
        self.assertEqual((found["count"], [item["card"]["about"] for item in found["items"]]), (2, ["character", "style"]), "characters first, a plain combo not at all")
        view, _ = combo_view({"name": "her", "data": her})
        self.assertEqual((view["outfits"], view["looks"]), ([{"name": "coat", "words": "long coat"}, {"name": "水手服", "words": "水手服"}], [{"name": "ink", "words": ""}]))
        covers = {combo["name"]: (combo["cover"], combo["image"]) for combo in ai_toolbox_catalog._combos()}
        self.assertEqual(covers["her"], (f"/anomalous/card_picture?name={red}", None))


if __name__ == "__main__":
    unittest.main()
