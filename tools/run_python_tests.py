"""Run discovery against private ComfyUI directories, including indexes created by imported modules."""
import sys
import tempfile
import unittest
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root), sys.argv[1]]
with tempfile.TemporaryDirectory(prefix="amb-unittest-") as base:
    from comfy.cli_args import args
    args.base_directory = base
    import folder_paths
    for name in ("user", "models", "input", "output", "temp"):
        (Path(base) / name).mkdir(exist_ok=True)
    tests = unittest.defaultTestLoader.discover(str(root / "tests"), pattern="test_*.py")
    result = unittest.TextTestRunner().run(tests)
    if not result.testsRun or not result.wasSuccessful():
        sys.exit(1)
