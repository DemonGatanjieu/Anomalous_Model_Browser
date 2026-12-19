"""Independent serial NDJSON pipes per channel. Each I/O thread bounds blocking writes."""
import atexit
from concurrent.futures import Future, TimeoutError
from contextlib import ExitStack, contextmanager, suppress
import json
import queue
import subprocess
import threading

MAX_FRAME_BYTES = 4 * 1024 * 1024


class Worker:
    def __init__(self, path, signature, channel="default"):
        self.signature = signature
        self.process = subprocess.Popen(
            [str(path), "--serve"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        self.requests = queue.Queue()
        name = "AMB engine pipe" if channel == "default" else f"AMB engine pipe ({channel})"
        self.thread = threading.Thread(target=self._exchange, name=name, daemon=True)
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


class _Channel:
    def __init__(self, name):
        self.name = name
        self.lock = threading.Lock()
        self.worker = None
        self.idle = None


_meta_cond = threading.Condition()
_paused = 0
_channels = {"default": _Channel("default"), "bulk": _Channel("bulk")}
_worker = None  # Mirrors the default channel worker for compatibility.
_idle = None


def _sync_default(channel):
    global _worker, _idle
    if channel.name == "default":
        _worker = channel.worker
        _idle = channel.idle


def _stop_channel(channel, abort=False):
    if channel.idle is not None:
        channel.idle.cancel()
        channel.idle = None
    if channel.worker is not None:
        channel.worker.close(abort=abort)
        channel.worker = None
    _sync_default(channel)


def _snapshot():
    with _meta_cond:
        return [ch for _, ch in sorted(_channels.items())]


def _get_channel(name):
    with _meta_cond:
        while _paused:
            _meta_cond.wait()
        channel = _channels.get(name)
        if channel is None:
            channel = _Channel(name)
            _channels[name] = channel
        return channel


@contextmanager
def stopped():
    """Keep native queries out until a store switch or one-shot invocation finishes."""
    global _paused
    with _meta_cond:
        _paused += 1
        channels = [ch for _, ch in sorted(_channels.items())]
    try:
        with ExitStack() as stack:
            for channel in channels:
                stack.enter_context(channel.lock)
            for channel in channels:
                _stop_channel(channel)
            yield
    finally:
        with _meta_cond:
            _paused -= 1
            if not _paused:
                _meta_cond.notify_all()


def close():
    for channel in _snapshot():
        with channel.lock:
            _stop_channel(channel)


def _expire(channel, timer):
    with channel.lock:
        if channel.idle is timer:
            _stop_channel(channel)


def call(path, signature, payload, timeout, channel="default"):
    frame = json.dumps(payload, separators=(",", ":")).encode()
    if len(frame) > MAX_FRAME_BYTES:
        raise ValueError("Native request exceeds 4 MiB")
    slot = _get_channel(channel)
    with slot.lock:
        if slot.worker is None or slot.worker.signature != signature or slot.worker.process.poll() is not None:
            _stop_channel(slot)
            slot.worker = Worker(path, signature, channel=slot.name)
            _sync_default(slot)
        if slot.idle is not None:
            slot.idle.cancel()
        try:
            result = slot.worker.call(frame + b"\n", timeout)
        except (OSError, ValueError, subprocess.SubprocessError):
            _stop_channel(slot, abort=True)
            raise
        timer = threading.Timer(60, lambda: _expire(slot, timer))
        timer.daemon = True
        slot.idle = timer
        _sync_default(slot)
        timer.start()
        if isinstance(result, dict) and "worker_error" in result:
            raise RuntimeError(result["worker_error"])
        return result


atexit.register(close)
