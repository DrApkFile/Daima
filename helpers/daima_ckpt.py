"""daima_ckpt: make a Python job movable by Daima in a few lines. One file, standard library only.

Copy it next to your job (`daima helpers` does that), then:

    import daima_ckpt as dc

    ck = dc.Checkpoint("ckpt/state.json")
    state = ck.load({"step": 0, "weights": [0.0, 0.0]})   # the saved state when Daima resumes the job
    while state["step"] < TOTAL:
        ...one step of work...
        state["step"] += 1
        ck.save(state, every=50)                          # atomic: a power cut never leaves half a file
        ck.progress(state["step"], TOTAL)                 # optional: shown on the Daima page

For a batch of independent items (an eval set, a list of files, a scrape):

    done = dc.Items("ckpt/results.jsonl")
    for item in done.todo(items, key=lambda it: it["id"]):
        done.mark(item["id"], score(item))                # one line per item, flushed to disk
    results = done.results()                              # {key: result} for every finished item

Daima sets DAIMA_RESUME=1 when it restarts a job from a checkpoint (on the Sprite after a power cut,
or back on the laptop after `daima take-back`). Without it the job starts fresh and old progress is cleared.
"""
import json
import os
import tempfile

__all__ = ["resuming", "where", "atomic_write", "save_json", "load_json", "Checkpoint", "Items"]


def resuming():
    """True when Daima asks this run to carry on from saved progress."""
    return os.environ.get("DAIMA_RESUME") == "1"


def where():
    """'laptop', 'sprite', or 'local' when run without Daima."""
    return os.environ.get("DAIMA_WHERE", "local")


def _fsync_dir(path):
    try:
        fd = os.open(path or ".", os.O_RDONLY)
    except OSError:
        return
    try:
        os.fsync(fd)
    except OSError:
        pass
    finally:
        os.close(fd)


def atomic_write(path, data):
    """Write bytes or text so that readers see the old file or the new one, never a mix.

    Writes a temp file (ending in .tmp, which Daima never uploads) in the same folder, flushes it to
    disk, then renames it over the target.
    """
    folder = os.path.dirname(path) or "."
    os.makedirs(folder, exist_ok=True)
    if isinstance(data, str):
        data = data.encode("utf-8")
    fd, tmp = tempfile.mkstemp(prefix="." + os.path.basename(path) + ".", suffix=".tmp", dir=folder)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    _fsync_dir(folder)


def save_json(path, obj):
    atomic_write(path, json.dumps(obj, sort_keys=True, separators=(",", ":")))


def load_json(path, default=None):
    try:
        with open(path, "rb") as f:
            return json.loads(f.read().decode("utf-8"))
    except FileNotFoundError:
        return default


class Checkpoint:
    """A single JSON state saved atomically, loaded back when Daima resumes the job."""

    def __init__(self, path="ckpt/state.json", progress_path="progress.json"):
        self.path = path
        self.progress_path = progress_path
        self.resumed = False
        self._saves = 0

    def load(self, default):
        """Saved state if resuming and one exists; otherwise `default` (and any old state is removed)."""
        if resuming():
            saved = load_json(self.path)
            if saved is not None:
                self.resumed = True
                return saved
        elif os.path.exists(self.path):
            os.unlink(self.path)
        return default

    def save(self, state, every=1, force=False):
        """Save every `every`-th call (and whenever force=True). Returns True when it wrote."""
        self._saves += 1
        if force or every <= 1 or self._saves % every == 0:
            save_json(self.path, state)
            return True
        return False

    def progress(self, step, total, **extra):
        save_json(self.progress_path, dict(extra, step=step, total=total, where=where()))


class Items:
    """A ledger of finished items: one JSON line per item, appended and flushed to disk.

    A power cut can leave half a line at the end; it is dropped on the next load and that item runs
    again. Each item's result is stored with it, so nothing is computed twice once its line is written.
    """

    def __init__(self, path="ckpt/items.jsonl"):
        self.path = path
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        if not resuming() and os.path.exists(path):
            os.unlink(path)
        self._done = {}
        self._load()
        self._f = open(path, "ab")

    def _load(self):
        if not os.path.exists(self.path):
            return
        with open(self.path, "rb") as f:
            raw = f.read()
        good = 0
        while True:
            nl = raw.find(b"\n", good)
            if nl < 0:
                break  # no complete line left: a last line cut short by a power cut is dropped
            try:
                rec = json.loads(raw[good:nl].decode("utf-8"))
                key, result = rec["k"], rec["r"]
            except (ValueError, UnicodeDecodeError, KeyError, TypeError):
                break
            self._done[key] = result
            good = nl + 1
        if good < len(raw):
            with open(self.path, "r+b") as f:
                f.truncate(good)

    def __contains__(self, key):
        return key in self._done

    def __len__(self):
        return len(self._done)

    def todo(self, items, key=lambda x: x):
        """Yield the items not yet marked done, in order."""
        for it in items:
            if key(it) not in self._done:
                yield it

    def mark(self, key, result=None):
        line = json.dumps({"k": key, "r": result}, sort_keys=True, separators=(",", ":")).encode("utf-8") + b"\n"
        self._f.write(line)
        self._f.flush()
        os.fsync(self._f.fileno())
        self._done[key] = result

    def results(self):
        return dict(self._done)

    def close(self):
        self._f.close()
