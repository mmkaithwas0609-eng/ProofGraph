"""Claims, pitch gaps and engagement staging for ProofGraph accounts.

confidence() combines source evidence by independent origin; build_claims()
turns the records backing an account into auditable facts; build_gap() and
stage() drive the sales view.
"""
import json
import re
from functools import lru_cache
from pathlib import Path

from common import normalise_name, pan_of, pin_district

# type -> (reliability, half-life days, stale-after days)
_TABLE = {
    "gst": (0.97, 365.0, 730.0),
    "order": (0.95, 180.0, 365.0),
    "udyam": (0.85, 365.0, 730.0),
    "tender": (0.75, 30.0, 60.0),
    "buyer": (0.75, 30.0, 60.0),   # a department named on GeM: same source and rules as its tenders
    "enquiry": (0.70, 120.0, 180.0),
    "session": (0.60, 7.0, 14.0),
    "job": (0.60, 45.0, 90.0),
}
_DEFAULT = (0.60, 120.0, 180.0)

# GSTIN first two digits -> state name
_GST_STATE = {
    "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab",
    "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana", "07": "Delhi",
    "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
    "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
    "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam",
    "19": "West Bengal", "20": "Jharkhand", "21": "Odisha",
    "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
    "27": "Maharashtra", "29": "Karnataka", "30": "Goa", "32": "Kerala",
    "33": "Tamil Nadu", "34": "Puducherry", "36": "Telangana",
    "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory",
    "99": "Centre",
}

_INSTITUTIONAL = (
    "school", "college", "universit", "institut", "govt lab", "government lab",
    "polytechnic", "academy",
)

CLAIM_KEYS = (
    "fact", "value", "state", "confidence", "last_seen_days", "origins",
    "pii", "sources",
)


def _s(value):
    if value is None:
        return ""
    return str(value).strip()


def _rtype(record):
    return _s(record.get("type")).lower()


def _age(record):
    """Age in days; a missing/unusable days_ago reads as fresh (0 days)."""
    try:
        age = float(record.get("days_ago"))
    except (TypeError, ValueError):
        return 0.0
    return max(0.0, age)


def _origin_key(record, index):
    """Records sharing origin_id count once; the rest stand alone."""
    origin = record.get("origin_id")
    if origin in (None, ""):
        return ("record", record.get("record_id"), index)
    return origin


def _freshest(sources):
    """One record per origin (the freshest sighting wins)."""
    best = {}
    for index, record in enumerate(sources):
        key = _origin_key(record, index)
        if key not in best or _age(record) < _age(best[key]):
            best[key] = record
    return best


def _meta(record):
    """(reliability, half-life, stale-after) for a record's type."""
    return _TABLE.get(_rtype(record), _DEFAULT)


def _freshness(record):
    reliability, half_life, _ = _meta(record)
    return 0.5 ** (_age(record) / half_life)


# ----------------------------------------------------------------- confidence

def confidence(sources):
    """Independent-origin confidence: 1 - prod(1 - reliability * 0.5**(age/half_life))."""
    if not sources:
        return 0.0
    product = 1.0
    for record in _freshest(sources).values():
        reliability, _, _ = _meta(record)
        product *= 1.0 - reliability * _freshness(record)
    return 1.0 - product


def _state(conf, sources):
    """Stale > everything; then Confirmed / Probable / Unknown by confidence."""
    fresh = list(_freshest(sources).values())
    if fresh and all(_age(r) > _meta(r)[2] for r in fresh):
        return "Stale"
    if conf >= 0.85:
        return "Confirmed"
    if conf >= 0.50:
        return "Probable"
    return "Unknown"


def _is_signal(record):
    return _rtype(record) in ("tender", "job") or (
        _rtype(record) == "session" and not record.get("logged_in")
    )


def _cap_state(state, sources):
    """Signals only ever support a claim to Probable."""
    if sources and all(_is_signal(r) for r in sources) and state == "Confirmed":
        return "Probable"
    return state


# ---------------------------------------------------------------------- facts

def _phone(record):
    digits = re.sub(r"\D", "", _s(record.get("phone")))
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits if len(digits) >= 10 else ""


@lru_cache(maxsize=None)
def _cached_district(pin):
    if not pin:
        return None
    info = pin_district(pin)
    if not info:
        return None
    return info.get("district"), info.get("state")


def _gst_state(gstin, record):
    state = _GST_STATE.get(gstin[:2])
    if not state:
        district = _cached_district(re.sub(r"\D", "", _s(record.get("pin"))))
        state = district[1] if district else None
    return state


def _pan_of(record):
    pan = _s(record.get("pan")).upper()
    if pan:
        return pan
    gstin = _s(record.get("gstin")).upper()
    return pan_of(gstin) if gstin else ""


def _fact_entries(records):
    """fact value -> supporting records, in a deterministic fact order."""
    groups = {}
    for record in records:
        gstin = _s(record.get("gstin")).upper()
        pan = _pan_of(record)
        phone = _phone(record)
        email = _s(record.get("email")).lower()
        pin = re.sub(r"\D", "", _s(record.get("pin")))
        contact = normalise_name(record.get("contact"))

        if gstin:
            state = _gst_state(gstin, record)
            value = f"{gstin} ({state})" if state else gstin
            groups.setdefault(("GSTIN", value, False), []).append(record)
        if pan:
            groups.setdefault(("PAN", pan, False), []).append(record)
        if phone:
            groups.setdefault(("Phone", phone, True), []).append(record)
        if email:
            groups.setdefault(("Email", email, True), []).append(record)
        if pin:
            district = _cached_district(pin)
            value = f"{pin} ({district[0]}, {district[1]})" if district else pin
            groups.setdefault(("PIN/district", value, False), []).append(record)
        if contact:
            groups.setdefault(
                ("Contact person", contact, True), []
            ).append(record)

    for key in sorted(groups):
        yield key, groups[key]


def _claim(fact, value, pii, sources):
    conf = confidence(sources)
    last_seen = min(_age(r) for r in sources)
    return {
        "fact": fact,
        "value": value,
        "state": _cap_state(_state(conf, sources), sources),
        "confidence": conf,
        "last_seen_days": int(last_seen) if last_seen.is_integer() else last_seen,
        "origins": sorted({str(k) for k in _freshest(sources)}),
        "pii": pii,
        "sources": [
            {
                "record_id": r.get("record_id"),
                "type": r.get("type"),
                "days_ago": int(_age(r)) if _age(r).is_integer() else _age(r),
                "reliability": _meta(r)[0],
                "freshness": _freshness(r),
            }
            for r in sorted(sources, key=lambda r: str(r.get("record_id")))
        ],
    }


def build_claims(account):
    """Auditable facts about an account. An empty account has nothing to claim."""
    records = list(account.get("records") or []) + list(account.get("signals") or [])
    if not records:
        return []
    return [
        _claim(fact, value, pii, sources) for (fact, value, pii), sources in _fact_entries(records)
    ]


# ------------------------------------------------------------------- gaps

@lru_cache(maxsize=1)
def _builds():
    path = Path(__file__).resolve().parent / "data" / "builds.json"
    try:
        data = json.loads(path.read_text())
    except Exception:
        return {}
    return {name: [p for p in parts if p] for name, parts in data.items()}


def _join(words):
    words = list(words)
    if not words:
        return ""
    if len(words) == 1:
        return words[0]
    return ", ".join(words[:-1]) + " and " + words[-1]


def _items_of(record):
    items = record.get("items")
    if isinstance(items, (list, tuple, set)):
        return [str(i).strip() for i in items if _s(i)]
    return [_s(items)] if _s(items) else []


def build_gap(account):
    """Pitch the missing parts of the build this account is closest to."""
    records = list(account.get("records") or []) + list(account.get("signals") or [])
    orders = [r for r in records if _rtype(r) == "order"]
    timing = _timing(account.get("legal_name"))
    if not orders:
        return {
            "build": None,
            "items": [],
            "reason": "No orders on file, so there is nothing to compare against a build yet.",
            "timing": timing,
        }

    bought_lower = {i.lower() for r in orders for i in _items_of(r)}
    builds = _builds()
    best, overlap = None, 0
    for name, parts in builds.items():  # ties keep the first build in the file
        hits = sum(1 for p in parts if p.lower() in bought_lower)
        if hits > overlap:
            best, overlap = name, hits

    if best is None:
        return {
            "build": None,
            "items": [],
            "reason": "Orders on file, but none of the parts match a known build.",
            "timing": timing,
        }

    parts = builds[best]
    bought = [p for p in parts if p.lower() in bought_lower]
    missing = [p for p in parts if p.lower() not in bought_lower]

    browsed = {}
    for record in records:
        if _rtype(record) != "session" or _age(record) > 14:
            continue
        for item in _items_of(record):
            key = item.lower()
            if key not in browsed or _age(record) < browsed[key]:
                browsed[key] = _age(record)
    hot = sorted(
        (p for p in missing if p.lower() in browsed),
        key=lambda p: (browsed[p.lower()], p),
    )
    cold = [p for p in missing if p not in hot]

    if hot:
        reason = (
            f"Bought {_join(bought)} but no "
            f"{_join(hot)}; browsed it this fortnight."
        )
    elif missing:
        reason = (
            f"Bought {_join(bought)} but no "
            f"{_join(cold)}."
        )
    else:
        reason = f"Bought every part of the {best} build, so there is no gap left to pitch."

    return {"build": best, "items": hot + cold, "reason": reason, "timing": timing}


def _timing(legal_name):
    name = _s(legal_name).lower()
    if any(word in name for word in _INSTITUTIONAL):
        return "Budget cycle: pitch in Feb-Mar"
    return None


# ------------------------------------------------------------------- staging

def stage(account):
    """Where the account sits in the sales funnel, checked in priority order."""
    records = list(account.get("records") or []) + list(account.get("signals") or [])

    def recent(types, within):
        return any(
            _rtype(r) in types and _age(r) <= within for r in records
        )

    if recent(("tender",), 45):
        return "Tendering"
    if recent(("session", "cart"), 10):
        return "Evaluating"
    orders = [r for r in records if _rtype(r) == "order"]
    if any(_age(r) <= 40 for r in orders):
        return "Active buyer"
    if orders:
        return "Repeat due"
    return "Prospect"