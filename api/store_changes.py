"""On-demand change notifications for local Windows store directories. The owning cache holds its lock.
Other filesystems and failed observations use the normal per-file manifest."""
import atexit
import os
from pathlib import Path

if os.name == "nt":
    import ctypes
    from ctypes import wintypes

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    first = kernel.FindFirstChangeNotificationW
    first.argtypes = [wintypes.LPCWSTR, wintypes.BOOL, wintypes.DWORD]
    first.restype = wintypes.HANDLE
    wait = kernel.WaitForSingleObject
    wait.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    close = kernel.FindCloseChangeNotification
    close.argtypes = [wintypes.HANDLE]
    invalid = ctypes.c_void_p(-1).value
    # File and directory names, attributes, length, last write, creation and access control.
    change_mask = 0x01 | 0x02 | 0x04 | 0x08 | 0x10 | 0x40 | 0x100


class StoreChanges:
    def __init__(self):
        self.handles = []
        self.identity = ()
        self.signalled = False
        atexit.register(self.close)

    def close(self):
        for handle in self.handles:
            close(handle)
        self.handles.clear()
        self.identity = ()

    def regular_files(self, paths):
        """A change through an outside link can escape a watch on this directory."""
        if not self.handles:
            return False
        try:
            for path in paths:
                info = os.stat(path, follow_symlinks=False)
                if info.st_nlink != 1 or info.st_file_attributes & 0x400:  # FILE_ATTRIBUTE_REPARSE_POINT
                    return False
        except OSError:
            return False
        return True

    def unchanged(self, roots):
        self.signalled = False
        if os.name != "nt":
            return False
        try:
            # The notification covers children. Stat the directory itself to detect replacement.
            identities = tuple((path, st.st_dev, st.st_ino, st.st_mtime_ns)
                               for path in roots for st in (os.stat(path),))
        except OSError:
            self.close()
            return False
        self.signalled = bool(self.handles) and (identities != self.identity or
                                                 any(wait(handle, 0) != 258 for handle in self.handles))  # WAIT_TIMEOUT
        if identities == self.identity and not self.signalled:
            return True
        self.close()
        for path, _, inode, _ in identities:
            # Network redirectors need not deliver notifications.
            if not inode or kernel.GetDriveTypeW(Path(path).anchor) != 3:  # DRIVE_FIXED
                self.close()
                return False
            handle = first(path, False, change_mask)
            if handle == invalid:
                self.close()
                return False
            self.handles.append(handle)
        self.identity = identities
        return False  # armed before reading any records, including the initial snapshot
