import json
import re
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def _real_pins():
    """PINs that occur in the official Udyam download, written by build_real.py."""
    try:
        return json.loads((Path(__file__).resolve().parent / "data" / "real" / "pins.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def normalise_name(name):
    if not isinstance(name, str) or not name.strip():
        return ""
    name = name.lower()
    name = name.replace("&", " and ")
    name = re.sub(r"\bm\s*/\s*s\b", " ", name)
    name = re.sub(r"[^a-z0-9\s]", " ", name)
    name = re.sub(r"\b(shree|shri|sri)\b", "sri", name)
    name = re.sub(r"\b(private\s+limited|pvt|ltd|llp|enterprises)\b", " ", name)
    return re.sub(r"\s+", " ", name).strip()


def pan_of(gstin):
    if not isinstance(gstin, str) or len(gstin) != 15:
        return None
    return gstin[2:12]


def pin_district(pin, allow_typo=True):
    if not isinstance(pin, str) or not pin.isdigit() or len(pin) != 6:
        return None
    path = Path(__file__).resolve().parent / "data" / "pin_district.json"
    try:
        data = json.loads(path.read_text())
    except Exception:
        return None
    if pin in data:
        return data[pin]
    seen = _real_pins().get(pin)      # a genuine PIN is never "corrected" to a neighbour
    if seen:
        return seen
    if allow_typo:
        matches = [
            info
            for known, info in data.items()
            if len(known) == 6 and known.isdigit()
            and sum(a != b for a, b in zip(pin, known)) == 1
        ]
        if len(matches) == 1:
            return matches[0]
    return None


def gst_check(gstin):
    if not isinstance(gstin, str) or len(gstin) != 15:
        return False
    if not re.fullmatch(r"[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{2}[0-9A-Z]", gstin):
        return False
    total = 0
    for i, c in enumerate(gstin[:14]):
        code = int(c) if c.isdigit() else ord(c) - ord("A") + 10
        product = code * (1 if i % 2 == 0 else 2)
        total += product // 36 + product % 36
    check = (36 - total % 36) % 36
    expected = str(check) if check < 10 else chr(ord("A") + check - 10)
    return expected == gstin[14]
