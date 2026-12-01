"""The API's way to delete the user's files: recycle_bin.py (shared with the scanner). What is
deleted in the sandbox's copy (sandbox.py) is removed at once: the copy is thrown away anyway, and
the Recycle Bin is not filled with things the user only tried."""

import os
import shutil

try:
    from ..recycle_bin import TrashUnavailable, move_to_trash as _recycle
except ImportError:  # loaded outside the package (tests)
    from recycle_bin import TrashUnavailable, move_to_trash as _recycle

from . import sandbox

__all__ = ["TrashUnavailable", "move_to_trash", "trash_failure"]


def move_to_trash(*paths):
    """recycle_bin.move_to_trash, but paths in the sandbox's copy are removed. Returns the paths gone."""
    tried = [os.path.abspath(path) for path in paths if path and os.path.lexists(path)]
    copied = [path for path in tried if sandbox.is_on() and sandbox.holds(path)]
    for path in copied:
        if os.path.isdir(path) and not os.path.islink(path):
            shutil.rmtree(path)
        else:
            os.remove(path)
    rest = [path for path in tried if path not in copied]
    return copied + (_recycle(*rest) if rest else [])


def trash_failure(exc):
    """What to tell the user when moving to the Recycle Bin did not happen."""
    if isinstance(exc, TrashUnavailable):
        return ("这个位置没有回收站（U 盘或网络盘），为了安全没有删除，请在文件管理器里手动删除。"
                " / No Recycle Bin here (USB or network drive); nothing was deleted, please delete it in your file manager.")
    if getattr(exc, "errno", None) == 32 or getattr(exc, "winerror", None) == 32 or "being used" in str(exc):
        return ("文件正在被使用（可能 ComfyUI 已经加载了它），没有删除。请先卸载模型或重启 ComfyUI。"
                " / The file is in use (ComfyUI may have it loaded); nothing was deleted.")
    return f"没有删除 / Not deleted: {exc}"
