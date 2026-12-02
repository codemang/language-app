"""My collections: verb collections the user makes from the verb dictionary,
saved on the Pi so every device sees the same ones.

state/collections.json: [{"id": str, "title": str, "verbs": [verb...], "created": epoch ms, "updated": epoch ms}]

Verbs are added and removed one at a time (not by sending the whole list), so two
devices editing the same collection don't undo each other's changes.
"""

import json
import secrets
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FILE = ROOT / "state" / "collections.json"
DICT = ROOT / "web" / "dict" / "v"
MAX_TITLE = 60
MAX_VERBS = 500
MAX_COLS = 100
_lock = threading.Lock()


def load():
    try:
        data = json.loads(FILE.read_text())
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def _write(data):
    FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1))
    tmp.replace(FILE)


def _title(body):
    v = body.get("title") if isinstance(body, dict) else None
    return " ".join(v.split())[:MAX_TITLE] if isinstance(v, str) else ""


def is_verb(verb):
    """A verb in the dictionary (web/dict/v/<verb>.json, built by dictionary.py)."""
    return (isinstance(verb, str) and 0 < len(verb) <= 60 and "/" not in verb and "\\" not in verb
            and not verb.startswith(".") and (DICT / f"{verb}.json").is_file())


def create(body):
    """body {title, verb?}: a new collection, with that verb in it if given."""
    title = _title(body)
    if not title:
        return None
    verb = body.get("verb")
    if verb is not None and not is_verb(verb):
        return None
    now = int(time.time() * 1000)
    col = {"id": secrets.token_hex(6), "title": title, "verbs": [verb] if verb else [], "created": now, "updated": now}
    with _lock:
        data = load()
        if len(data) >= MAX_COLS:
            return None
        data.append(col)
        _write(data)
    return col


def update(col_id, body):
    """body {title} renames; {add: verb} / {remove: verb} changes the verbs. Returns the collection."""
    if not isinstance(body, dict):
        return None
    title = _title(body) if "title" in body else None
    add, remove = body.get("add"), body.get("remove")
    if title == "" or (add is not None and not is_verb(add)) or (remove is not None and not isinstance(remove, str)):
        return None
    with _lock:
        data = load()
        for c in data:
            if c.get("id") != col_id:
                continue
            if title:
                c["title"] = title
            if add and add not in c["verbs"]:
                if len(c["verbs"]) >= MAX_VERBS:
                    return None
                c["verbs"].append(add)
            if remove:
                c["verbs"] = [v for v in c["verbs"] if v != remove]
            c["updated"] = int(time.time() * 1000)
            _write(data)
            return c
    return None


def delete(col_id):
    with _lock:
        data = load()
        keep = [c for c in data if c.get("id") != col_id]
        if len(keep) == len(data):
            return False
        _write(keep)
    return True
