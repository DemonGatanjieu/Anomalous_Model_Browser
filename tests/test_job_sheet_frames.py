"""The job sheet's frames (api/job_sheets.py): every run's pictures kept by frame and round, read apart from the
word sent on each change, capped; one picture chosen per frame; a frame drawn again after the sheet ended, by
the asking page and no longer on the AI's step; a row's own words (label). ComfyUI's queue and history are
stand-ins; kept in a temporary folder."""
import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(PLUGIN), str(PLUGIN.parents[1])]

from api import ai_tasks, job_sheets  # noqa: E402

TMP = tempfile.mkdtemp(prefix="amb_job_frames_")
FLOW = {"nodes": [{"id": 1, "type": "KSampler"}], "links": []}
PAGE, OTHER = "page-aaaa-1111", "page-bbbb-2222"


class Queue:
    def __init__(self):
        self.history = {}

    def get_history(self, prompt_id=None):
        return {prompt_id: self.history[prompt_id]} if prompt_id in self.history else {}

    def delete_queue_item(self, match):
        return True

    def interrupt_if_running(self, prompt_id):
        return True


def made(*names):
    return {"status": {"status_str": "success", "completed": True},
            "outputs": {"9": {"images": [{"filename": name, "subfolder": "sheet", "type": "output"} for name in names]}}}


class FrameTests(unittest.TestCase):
    def setUp(self):
        ai_tasks.tasks_dir = lambda: os.path.join(TMP, "ai_tasks")
        os.makedirs(ai_tasks.tasks_dir(), exist_ok=True)
        ai_tasks._tasks = None
        for folder in (TMP, ai_tasks.tasks_dir()):
            for name in os.listdir(folder):
                if os.path.isfile(os.path.join(folder, name)):
                    os.remove(os.path.join(folder, name))
        self.queue = Queue()
        patch = mock.patch("api.ai_task_runs._queue", return_value=self.queue)
        patch.start()
        self.addCleanup(patch.stop)
        self.output = os.path.join(TMP, "output")
        shutil.rmtree(self.output, ignore_errors=True)
        os.makedirs(os.path.join(self.output, "sheet"))
        folder = mock.patch.object(ai_tasks.folder_paths, "get_output_directory", return_value=self.output)
        folder.start()
        self.addCleanup(folder.stop)
        self.sheet = job_sheets.start({"rows": [{"prompt": "hero, rooftop", "label": "rooftop", "count": 2}, "hero, alley"],
                                       "count": 1, "workflow": FLOW, "page": PAGE})

    def run_all(self, pictures):
        """Queues and finishes every run of the sheet; `pictures[i]` the names run i makes."""
        sheet = self.sheet["id"]
        for index, names in enumerate(pictures):
            pid = f"p{index}-{time.time()}"
            job_sheets.report({"id": sheet, "page": PAGE, "queued": [[pid, index]], "at": index + 1})
            self.queue.history[pid] = made(*names)
            for name in names:
                Path(self.output, "sheet", name).write_bytes(b"picture")
            job_sheets.report({"id": sheet, "page": PAGE, "finished": [[pid, "ok"]]})

    def test_runs_and_labels(self):
        self.assertEqual(self.sheet["runs"], [[0, 0], [0, 1], [1, 0]], "rows in order, each row's rounds together")
        self.assertEqual(self.sheet["rows"][0]["label"], "rooftop")
        self.assertNotIn("label", self.sheet["rows"][1])
        with self.assertRaisesRegex(job_sheets.SheetError, "label"):
            job_sheets.rows_of([{"prompt": "a", "label": 3}])
        long = ", ".join(["tag"] * 400)  # a whole saved prompt taken into a frame
        self.assertEqual(job_sheets.rows_of([{"prompt": long, "label": long}])[0]["label"], long)
        old = dict(self.sheet, rows=[{"count": 2}, {"count": 1}])
        old.pop("runs")
        self.assertEqual(job_sheets._runs(old), [[0, 0], [0, 1], [1, 0]], "a sheet from before has its runs worked out")

    def test_every_picture_kept_by_frame_and_round(self):
        self.run_all([["a1.png", "a2.png"], ["b1.png"], ["c1.png"]])
        shown = job_sheets.current()
        self.assertNotIn("made", shown, "the word sent on each change stays small")
        self.assertEqual(shown["made_rev"], 3)
        found = job_sheets.results(self.sheet["id"])
        self.assertEqual([frame["label"] for frame in found["frames"]], ["rooftop", "hero, alley"])
        rounds = found["frames"][0]["rounds"]
        self.assertEqual([(item["round"], [p["filename"] for p in item["pictures"]]) for item in rounds],
                         [(0, ["a1.png", "a2.png"]), (1, ["b1.png"])])
        self.assertEqual(found["frames"][1]["rounds"][0]["pictures"][0]["filename"], "c1.png")
        self.assertEqual(len(shown["last"]), 4, "the card's newest pictures and the AI step go on as before")
        with self.assertRaisesRegex(job_sheets.SheetError, "gone"):
            job_sheets.results("nope")

    def test_pictures_gone_since_are_counted_not_listed(self):
        self.run_all([["a1.png", "a2.png"], ["b1.png"], ["c1.png"]])
        os.remove(os.path.join(self.output, "sheet", "a1.png"))
        os.remove(os.path.join(self.output, "sheet", "c1.png"))
        frames = job_sheets.results(self.sheet["id"])["frames"]
        self.assertEqual([([p["filename"] for p in item["pictures"]], item.get("gone")) for frame in frames for item in frame["rounds"]],
                         [(["a2.png"], 1), (["b1.png"], None), ([], 1)])
        shutil.rmtree(self.output)
        self.assertEqual([item["gone"] for frame in job_sheets.results(self.sheet["id"])["frames"] for item in frame["rounds"]], [2, 1, 1])

    def test_a_picture_outside_the_output_folder_is_not_there(self):
        Path(TMP, "outside.png").write_bytes(b"picture")
        there = job_sheets._still_there()
        self.assertFalse(there({"filename": "outside.png", "subfolder": ".."}))
        self.assertFalse(there({"filename": "../outside.png", "subfolder": ""}))

    def test_caps(self):
        with mock.patch.object(job_sheets, "PER_RUN", 2), mock.patch.object(job_sheets, "KEPT", 3):
            self.run_all([["a.png", "b.png", "c.png"], ["d.png", "e.png"], ["f.png"]])
        rounds = [item for frame in job_sheets.results(self.sheet["id"])["frames"] for item in frame["rounds"]]
        self.assertEqual([len(item["pictures"]) for item in rounds], [2, 1, 0])
        self.assertEqual([item.get("cut", 0) for item in rounds], [1, 1, 1], "a run says how many it left out")
        self.assertEqual(job_sheets.current()["pictures"], 6, "every picture is still counted")

    def test_one_picture_chosen_per_frame(self):
        self.run_all([["a1.png"], ["b1.png"], ["c1.png"]])
        sheet = job_sheets.choose(self.sheet["id"], 0, {"filename": "b1.png", "subfolder": "sheet"})
        self.assertEqual(sheet["finals"], {"0": {"filename": "b1.png", "subfolder": "sheet"}})
        with self.assertRaisesRegex(job_sheets.SheetError, "not one this frame made"):
            job_sheets.choose(self.sheet["id"], 0, {"filename": "c1.png", "subfolder": "sheet"})
        with self.assertRaisesRegex(job_sheets.SheetError, "row is"):
            job_sheets.choose(self.sheet["id"], 5, None)
        self.assertEqual(job_sheets.choose(self.sheet["id"], 0, None)["finals"], {})

    def test_a_frame_drawn_again(self):
        self.run_all([["a1.png"], ["b1.png"], ["c1.png"]])
        job_sheets.report({"id": self.sheet["id"], "page": PAGE, "state": "done"})
        answer = job_sheets.more(self.sheet["id"], 0, 2, OTHER)
        sheet = answer["sheet"]
        self.assertTrue(answer["run"], "the ended sheet goes again, run by the asking page")
        self.assertEqual((sheet["state"], sheet["page"], sheet["total"]), ("running", OTHER, 5))
        self.assertEqual(sheet["runs"][3:], [[0, 2], [0, 3]], "new rounds of that frame, at the end")
        going = job_sheets.more(self.sheet["id"], 1, 1, PAGE)
        self.assertFalse(going["run"], "a going sheet takes them after the runs it has")
        self.assertEqual(going["sheet"]["runs"][-1], [1, 1])
        with self.assertRaisesRegex(job_sheets.SheetError, "count"):
            job_sheets.more(self.sheet["id"], 0, 0, PAGE)

    def test_drawing_again_leaves_the_ai_step_alone(self):
        task = ai_tasks.start_task("frames")["id"]
        result = {"structuredContent": {"sheet": self.sheet["id"]}, "content": [{"type": "text", "text": "ok"}]}
        step = ai_tasks.finish_step("AI", "run_workflow", {"sheet": {}}, result, time.time(), task_id=task)
        job_sheets.attach(self.sheet["id"], step["id"])
        self.run_all([["a1.png"], ["b1.png"], ["c1.png"]])
        job_sheets.report({"id": self.sheet["id"], "page": PAGE, "state": "done"})
        shown = next(item for item in ai_tasks.get_task(task)["steps"] if item["id"] == step["id"])
        self.assertEqual(shown["state"], "done")
        job_sheets.more(self.sheet["id"], 1, 1, PAGE)
        shown = next(item for item in ai_tasks.get_task(task)["steps"] if item["id"] == step["id"])
        self.assertEqual(shown["state"], "done", "the AI's run stays ended; the new rounds are the user's")
        self.assertIsNone(job_sheets.current()["step"])


if __name__ == "__main__":
    unittest.main()
