"""Recent words: Spanish / English pairs the user adds by hand, saved on the Pi so
every device sees the same list.

state/words.json: [{"id": str, "es": str, "en": str, "added": epoch ms, "updated": epoch ms,
                    plus, once practised (spaced repetition, scheduled by web/words.js):
                    "due": epoch ms, "interval": days, "ease": float, "reps": int,
                    "lapses": int, "reviewed": epoch ms}]
"""

import json
import secrets
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FILE = ROOT / "state" / "words.json"
MAX_LEN = 200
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


def _text(body, key):
    v = body.get(key) if isinstance(body, dict) else None
    return " ".join(v.split())[:MAX_LEN] if isinstance(v, str) else ""


def add(body):
    es, en = _text(body, "es"), _text(body, "en")
    if not es or not en:
        return None
    now = int(time.time() * 1000)
    word = {"id": secrets.token_hex(6), "es": es, "en": en, "added": now, "updated": now}
    with _lock:
        data = load()
        data.append(word)
        _write(data)
    return word


def edit(word_id, body):
    es, en = _text(body, "es"), _text(body, "en")
    if not es or not en:
        return None
    with _lock:
        data = load()
        for w in data:
            if w.get("id") == word_id:
                w.update(es=es, en=en, updated=int(time.time() * 1000))
                _write(data)
                return w
    return None


def delete(word_id):
    with _lock:
        data = load()
        keep = [w for w in data if w.get("id") != word_id]
        if len(keep) == len(data):
            return False
        _write(keep)
    return True


def _review_fields(body):
    """The schedule fields, checked and clamped (input comes from the browser)."""
    if not isinstance(body, dict):
        return None
    try:
        return {"due": max(0, int(body["due"])), "interval": min(36500, max(0, int(body["interval"]))),
                "ease": round(min(5.0, max(1.3, float(body["ease"]))), 3), "reps": max(0, int(body["reps"])),
                "lapses": max(0, int(body["lapses"])), "reviewed": max(0, int(body["reviewed"]))}
    except (KeyError, TypeError, ValueError):
        return None


def review(word_id, body):
    """Store a word's new schedule. A device that was offline may send an older
    review late: the one with the newer "reviewed" wins. Returns the word."""
    r = _review_fields(body)
    if r is None:
        return None
    with _lock:
        data = load()
        for w in data:
            if w.get("id") == word_id:
                if w.get("reviewed", 0) <= r["reviewed"]:
                    w.update(r)
                    _write(data)
                return w
    return None
