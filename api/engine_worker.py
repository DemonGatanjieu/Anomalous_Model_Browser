"""One serial NDJSON pipe per host process. The I/O thread also bounds blocking writes."""
import atexit
from concurrent.futures import Future, TimeoutError
from contextlib import contextmanager, suppress
import json
import queue
import subprocess
import threading


class Worker:
    def __init__(self, path, signature):
        self.signature = signature
        self.process = subprocess.Popen(
            [str(path), "--serve"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        self.requests = queue.Queue()
        self.thread = threading.Thread(target=self._exchange, name="AMB engine pipe", daemon=True)
        self.thread.start()

    def _exchange(self):
        proc = self.process
        while (item := self.requests.get()) is not None:
            frame, reply = item
            try:
                proc.stdin.write(frame)
                proc.stdin.flush()
                line = proc.stdout.readline()
                if not line:
                    raise BrokenPipeError("Native worker closed its output")
                reply.set_result(json.loads(line))
            except (OSError, ValueError) as error:
                reply.set_exception(error)
                return

    def call(self, frame, timeout):
        reply = Future()
        self.requests.put((frame, reply))
        try:
            return reply.result(timeout=timeout)
        except TimeoutError as error:
            raise subprocess.TimeoutExpired(self.process.args, timeout) from error

    def close(self, abort=False):
        self.requests.put(None)
        if abort and self.process.poll() is None:
            self.process.kill()  # interrupt an outstanding pipe read/write
        self.thread.join()
        # A child that exited during a write may already have closed its end.
        with suppress(BrokenPipeError):
            self.process.stdin.close()  # EOF releases an idle worker’s SQLite handles
        try:
            self.process.wait(timeout=1)
        except subprocess.TimeoutExpired:
            self.process.kill()
            self.process.wait()
        self.process.stdout.close()


_lock = threading.Lock()
_worker = None
_idle = None


def _stop(abort=False):
    global _worker, _idle
    if _idle is not None:
        _idle.cancel()
        _idle = None
    if _worker is not None:
        _worker.close(abort=abort)
        _worker = None


@contextmanager
def stopped():
    """Keep native queries out until a store switch or one-shot invocation finishes."""
    with _lock:
        _stop()
        yield


def close():
    with _lock:
        _stop()


def _expire():
    with _lock:
        if _idle is threading.current_thread():
            _stop()


def call(path, signature, payload, timeout):
    global _worker, _idle
    frame = json.dumps(payload, separators=(",", ":")).encode()
    if len(frame) > 65536:
        raise ValueError("Native request exceeds 64 KiB")
    with _lock:
        if _worker is None or _worker.signature != signature or _worker.process.poll() is not None:
            _stop()
            _worker = Worker(path, signature)
        if _idle is not None:
            _idle.cancel()
        try:
            result = _worker.call(frame + b"\n", timeout)
        except (OSError, ValueError, subprocess.SubprocessError):
            _stop(abort=True)
            raise
        _idle = threading.Timer(60, _expire)
        _idle.daemon = True
        _idle.start()
        if isinstance(result, dict) and "worker_error" in result:
            raise RuntimeError(result["worker_error"])
        return result


atexit.register(close)
