"""A task's row reads damaged records without failing: one bad file never empties the task lists."""
import unittest

import json
import os

from test_ai_tasks import PLUGIN, isolate  # noqa: F401 (puts the plugin, and ComfyUI's folder_paths, on the path)
from api import ai_panels, ai_tasks  # noqa: E402
from api.ai_task_summary import task_summary  # noqa: E402


class DamagedRecords(unittest.TestCase):
    def test_steps_of_every_odd_shape_still_give_a_row(self):
        task = {"id": "t1", "title": "Odd", "steps": [
            "not a step",
            None,
            {"id": "a", "kind": "panel", "panel": "text, not an object", "answers": None},
            {"id": "b", "kind": "panel", "panel": {"title": "x", "blocks": [None, {"type": "choices"}, {"type": "input", "id": "q"}]}, "answers": None},
            {"id": "c", "kind": "run", "ok": True, "state": "done", "results": None},
            {"id": "d", "kind": "note", "tool": "report", "ok": True, "results": [{"type": "image"}, "x",
                                                                              {"type": "image", "filename": "a.png", "subfolder": "", "folder": "output"}]},
            {"id": "e", "kind": None, "tool": None, "ok": True, "at": None, "state": "running"},
        ]}
        row = task_summary(task, now=1000)
        self.assertEqual(row["steps"], 5, "only the steps that are objects count")
        self.assertEqual(row["asks"], 1, "the one question with an id nobody answered")
        self.assertEqual(row["cover"]["filename"], "a.png", "a picture without a file name is no cover")
        self.assertEqual(row["kinds"]["other"], 1)
        self.assertEqual(row["images"], 0)

    def test_no_steps_at_all(self):
        for steps in (None, "", {}, []):
            row = task_summary({"id": "t2", "steps": steps}, now=1000)
            self.assertEqual((row["steps"], row["asks"], row["cover"]), (0, 0, None))


class DamagedFiles(unittest.TestCase):
    def test_a_damaged_file_loads_mended_and_spoils_nothing_else(self):
        isolate()
        damaged = {"format": ai_tasks.FORMAT, "id": "1_bad", "title": "Bad", "updated": 2, "steps": [
            None, "text", 7,
            {"id": "a", "kind": "panel", "panel": "text"},
            {"id": "b", "kind": "panel", "panel": {"id": "p1", "blocks": [None, {"type": "input", "id": "q"}]}, "answers": "x"},
            {"id": "c", "kind": "run", "state": "asking", "gate": {"gate": "gpu"}, "results": None},
        ]}
        good = {"format": ai_tasks.FORMAT, "id": "2_good", "title": "Good", "updated": 1, "steps": []}
        for task in (damaged, good):
            with open(os.path.join(ai_tasks.tasks_dir(), f"{task['id']}.json"), "w", encoding="utf-8") as out:
                json.dump(task, out)
        ai_tasks._tasks = None
        rows = ai_tasks.list_tasks()
        self.assertEqual([row["id"] for row in rows], ["1_bad", "2_good"], "both load, the good one after the bad")
        mended = ai_tasks.get_task("1_bad")
        self.assertEqual(len(mended["steps"]), 3)
        self.assertEqual(mended["steps"][0]["panel"], {"blocks": []})
        self.assertEqual(mended["steps"][1]["answers"], {})
        self.assertEqual(mended["steps"][2]["results"], [])
        with ai_tasks._lock:
            self.assertEqual(ai_panels._find("p1")[1]["id"], "b", "a question can still be found across every task")
            self.assertEqual(ai_panels._find("nope"), (None, None))


if __name__ == "__main__":
    unittest.main()
