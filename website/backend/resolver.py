"""Entity resolution over ProofGraph records.

evidence() scores a pair of records; resolve() clusters core records into
accounts and attaches signal records (tender/job/anonymous session) as
evidence only. review_label()/review_queue() support human review.
"""
import math
import re
from functools import lru_cache

from rapidfuzz.distance import JaroWinkler

from common import normalise_name, pan_of, pin_district

SIGNAL_TYPES = {"tender", "job"}
_FREE_DOMAINS = {"gmail.com", "googlemail.com"}
_BLOCK_CAP = 100


# ---------------------------------------------------------------- helpers

def _s(value):
    """Coerce a record field to a stripped string ('' when missing)."""
    if value is None:
        return ""
    return str(value).strip()


def _prob(score):
    x = score - 6.0
    if x >= 0:
        return 1.0 / (1.0 + math.exp(-x))
    e = math.exp(x)
    return e / (1.0 + e)


def _pan(record):
    """Effective PAN: explicit pan field, else derived from the GSTIN."""
    pan = _s(record.get("pan")).upper()
    if pan:
        return pan
    return pan_of(_s(record.get("gstin")).upper()) or ""


def _phone(record):
    digits = re.sub(r"\D", "", _s(record.get("phone")))
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits if len(digits) >= 10 else ""


def _email(record):
    return _s(record.get("email")).lower()


def _domain(record):
    email = _email(record)
    return email.split("@", 1)[1] if "@" in email else ""


def _is_company_domain(domain):
    return bool(domain) and domain not in _FREE_DOMAINS


def _cmp_name(record, use_normalisation):
    name = _s(record.get("name"))
    if use_normalisation:
        return normalise_name(name)
    return re.sub(r"\s+", " ", name.lower()).strip()


@lru_cache(maxsize=None)
def _district_of(pin):
    if not pin:
        return None
    info = pin_district(pin)
    if not info:
        return None
    return (info.get("district"), info.get("state"))


def _is_signal(record):
    rtype = _s(record.get("type")).lower()
    if rtype in SIGNAL_TYPES:
        return True
    return rtype == "session" and not record.get("logged_in")


def _label_between(labels, a_id, b_id):
    if not labels:
        return None
    return labels.get((a_id, b_id)) or labels.get((b_id, a_id))


# ---------------------------------------------------------------- evidence

def _evidence_info(a, b, use_pan_linking=True, use_normalisation=True, guard=True):
    score = 0.0
    points = 0.0
    reasons, strong, weak, against = [], [], [], []
    flags = set()
    parts = []  # one entry per clue that fired; ai/explain.py shows exactly these numbers
    blocked = False

    def add(bucket, clue, text, d_score, d_points):
        nonlocal score, points
        score += d_score
        points += d_points
        reasons.append(text)
        bucket.append(text)
        parts.append({"clue": clue, "text": text, "weight": d_score, "points": d_points})

    gstin_a = _s(a.get("gstin")).upper()
    gstin_b = _s(b.get("gstin")).upper()
    pan_a, pan_b = _pan(a), _pan(b)

    # --- GSTIN / PAN identity rules (each fires once) ---
    if gstin_a and gstin_a == gstin_b:
        add(strong, "gstin", f"same GSTIN ({gstin_a})", 9.0, 1.0)
        flags.add("gstin")
    elif pan_a and pan_a == pan_b and use_pan_linking:
        type_a = _s(a.get("type")).lower()
        type_b = _s(b.get("type")).lower()
        if gstin_a and gstin_b:
            add(strong, "pan", f"different GSTINs but same PAN ({pan_a})", 7.0, 1.0)
        elif (type_a == "udyam" and gstin_b) or (type_b == "udyam" and gstin_a):
            add(strong, "pan", f"same PAN ({pan_a}) — Udyam record vs GSTIN record", 7.0, 1.0)
        else:
            add(strong, "pan", f"same PAN ({pan_a})", 7.0, 1.0)
        flags.add("pan")

    # PAN clash: hard cannot-link
    if guard and use_pan_linking and pan_a and pan_b and pan_a != pan_b:
        add(against, "pan_conflict", f"different PANs ({pan_a} vs {pan_b}) — cannot-link", -12.0, 0.0)
        blocked = True
        flags.add("pan_clash")

    # --- phone ---
    phone_a, phone_b = _phone(a), _phone(b)
    if phone_a and phone_a == phone_b:
        add(strong, "phone", f"same phone ({phone_a})", 6.0, 1.0)
        flags.add("phone")

    # --- email: logged-in session > shared company domain ---
    email_a, email_b = _email(a), _email(b)
    type_a = _s(a.get("type")).lower()
    type_b = _s(b.get("type")).lower()
    logged_in_session = (
        (type_a == "session" and a.get("logged_in"))
        or (type_b == "session" and b.get("logged_in"))
    )
    if (
        logged_in_session
        and email_a
        and email_a == email_b
        and _is_company_domain(_domain(a))
    ):
        add(strong, "login", f"logged-in session with same company email ({email_a})", 9.0, 2.0)
        flags.add("login")
    elif (
        email_a
        and email_a == email_b
        or (_domain(a) and _domain(a) == _domain(b))
    ):
        if _is_company_domain(_domain(a)):
            add(weak, "domain", f"same company email domain ({_domain(a)})", 5.0, 1.0)
            flags.add("domain")

    # --- name ---
    name_a = _cmp_name(a, use_normalisation)
    name_b = _cmp_name(b, use_normalisation)
    if name_a and name_b:
        if name_a == name_b:
            add(strong, "exact_name", f"exact name match ({name_a!r})", 8.0, 1.5)
            flags.add("exact_name")
        else:
            sim = JaroWinkler.similarity(name_a, name_b)
            if sim >= 0.96:
                add(strong, "name_96", f"very similar names ({name_a!r} ~ {name_b!r}, {sim:.2f})", 5.0, 1.0)
            elif sim >= 0.90:
                add(weak, "name_90", f"similar names ({name_a!r} ~ {name_b!r}, {sim:.2f})", 3.0, 0.5)
            elif sim < 0.70:
                add(against, "name_low", f"names dissimilar ({name_a!r} vs {name_b!r}, {sim:.2f})", -4.0, 0.0)

    # --- PIN / district ---
    pin_a = re.sub(r"\D", "", _s(a.get("pin")))
    pin_b = re.sub(r"\D", "", _s(b.get("pin")))
    if pin_a and pin_a == pin_b:
        add(weak, "pin", f"same PIN ({pin_a})", 1.5, 0.5)
    elif pin_a and pin_b:
        dist_a, dist_b = _district_of(pin_a), _district_of(pin_b)
        if dist_a and dist_a == dist_b:
            add(weak, "district", f"same district ({dist_a[0]}, {dist_a[1]})", 1.0, 0.5)

    # --- contact person ---
    contact_a = _cmp_name({"name": a.get("contact")}, use_normalisation)
    contact_b = _cmp_name({"name": b.get("contact")}, use_normalisation)
    if contact_a and contact_a == contact_b:
        add(weak, "contact", f"same contact person ({contact_a!r})", 2.0, 0.5)

    # --- shared IP (weak signal, no points) ---
    ip_a, ip_b = _s(a.get("ip")), _s(b.get("ip"))
    if ip_a and ip_a == ip_b:
        add(weak, "ip", f"shared IP ({ip_a})", 2.0, 0.0)

    return {
        "score": score,
        "points": points,
        "probability": _prob(score),
        "reasons": reasons,
        "strong": strong,
        "weak": weak,
        "against": against,
        "blocked": blocked,
        "flags": flags,
        "parts": parts,
    }


def evidence(a, b, use_pan_linking=True, use_normalisation=True):
    """Score a pair of records -> (score, points, reasons, blocked)."""
    info = _evidence_info(a, b, use_pan_linking, use_normalisation)
    return info["score"], info["points"], info["reasons"], info["blocked"]


# ---------------------------------------------------------------- blocking

def _block_keys(record):
    keys = []
    gstin = _s(record.get("gstin")).upper()
    if gstin:
        keys.append(("gstin", gstin))
    pan = _pan(record)
    if pan:
        keys.append(("pan", pan))
    phone = _phone(record)
    if phone:
        keys.append(("phone", phone))
    email = _email(record)
    if email:
        keys.append(("email", email))
    domain = _domain(record)
    if _is_company_domain(domain):
        keys.append(("domain", domain))
    full_name = normalise_name(_s(record.get("name")))
    if full_name:   # equal names always meet, even when every word in them is too common to index
        keys.append(("name", full_name))
    for token in full_name.split():
        if len(token) >= 3 and token not in ("sri", "and", "the"):
            keys.append(("tok", token))
    pin = re.sub(r"\D", "", _s(record.get("pin")))
    if pin:
        keys.append(("pin", pin))
        district = _district_of(pin)
        if district:
            keys.append(("dist", district))
    contact = normalise_name(_s(record.get("contact")))
    if contact:
        keys.append(("contact", contact))
    return keys


def _candidate_pairs(records):
    """Index pairs (i, j), i < j, sharing at least one blocking key."""
    blocks = {}
    for idx, record in enumerate(records):
        for key in _block_keys(record):
            blocks.setdefault(key, []).append(idx)
    pairs = set()
    for members in blocks.values():
        if len(members) > _BLOCK_CAP:
            continue  # oversized block (e.g. common token): skip for speed
        for x in range(len(members)):
            for y in range(x + 1, len(members)):
                i, j = members[x], members[y]
                pairs.add((i, j) if i < j else (j, i))
    return pairs


# ---------------------------------------------------------------- resolve

class _UnionFind:
    def __init__(self, n):
        self.parent = list(range(n))
        self.pans = [set() for _ in range(n)]

    def find(self, x):
        root = x
        while self.parent[root] != root:
            root = self.parent[root]
        while self.parent[x] != root:
            self.parent[x], x = root, self.parent[x]
        return root

    def union(self, x, y):
        rx, ry = self.find(x), self.find(y)
        if rx == ry:
            return rx
        if ry < rx:
            rx, ry = ry, rx
        self.parent[ry] = rx
        self.pans[rx] |= self.pans[ry]
        return rx


def _legal_name(records):
    def rank(r):
        return (0 if _s(r.get("gstin")) else 1, str(r.get("record_id")))

    for record in sorted(records, key=rank):
        name = _s(record.get("name"))
        if name:
            return name
    return ""


def resolve(records, labels, use_pan_linking=True, use_normalisation=True,
            merge_probability=0.90, signal_probability=0.50, guard=True):
    """Cluster records into accounts. Deterministic; never crashes.

    The last three arguments exist for the Simulator page. guard=False switches off the
    2-point rule and the PAN block, to show what the false-merge guard is worth."""
    if not records:
        return []
    records = list(records)
    labels = labels or {}
    n = len(records)
    signal = [_is_signal(r) for r in records]
    core = [i for i in range(n) if not signal[i]]

    id_of = {}
    for i, r in enumerate(records):
        rid = r.get("record_id")
        if rid is not None and rid not in id_of:
            id_of[rid] = i

    pairs = _candidate_pairs(records)
    # labelled pairs must be considered even if blocking missed them
    for (a_id, b_id) in labels:
        if a_id in id_of and b_id in id_of:
            i, j = id_of[a_id], id_of[b_id]
            if i != j:
                pairs.add((min(i, j), max(i, j)))

    infos = {}
    core_pairs = []
    signal_pairs = {}  # signal idx -> [core idx, ...]
    for i, j in pairs:
        if signal[i] and signal[j]:
            continue
        info = _evidence_info(
            records[i], records[j], use_pan_linking, use_normalisation, guard
        )
        infos[(i, j)] = info
        if signal[i] or signal[j]:
            sig, cor = (i, j) if signal[i] else (j, i)
            signal_pairs.setdefault(sig, []).append(cor)
        else:
            core_pairs.append((i, j))

    uf = _UnionFind(n)
    for i in core:
        pan = _pan(records[i])
        if pan:
            uf.pans[i].add(pan)

    def try_merge(i, j, info):
        label = _label_between(
            labels, records[i].get("record_id"), records[j].get("record_id")
        )
        if label == "different":
            return False
        if label != "same":
            if (info["blocked"] or info["probability"] < merge_probability
                    or (guard and info["points"] < 2)):
                return False
        ri, rj = uf.find(i), uf.find(j)
        if ri == rj:
            return True
        pans_i, pans_j = uf.pans[ri], uf.pans[rj]
        if guard and pans_i and pans_j and pans_i.isdisjoint(pans_j):
            return False  # cluster cannot-link: PAN sets never overlap
        uf.union(i, j)
        return True

    def stage_of(pair):
        info = infos[pair]
        label = _label_between(
            labels,
            records[pair[0]].get("record_id"),
            records[pair[1]].get("record_id"),
        )
        if label == "same":
            return 0
        if info["flags"] & {"gstin", "pan", "login"}:
            return 1
        if "exact_name" in info["flags"]:
            return 2
        return 3

    def pair_sort_key(pair):
        i, j = pair
        return (
            stage_of(pair),
            -infos[pair]["probability"],
            str(records[i].get("record_id")),
            str(records[j].get("record_id")),
        )

    for i, j in sorted(core_pairs, key=pair_sort_key):
        try_merge(i, j, infos[(i, j)])

    # --- assemble core accounts deterministically ---
    clusters = {}
    for i in core:
        clusters.setdefault(uf.find(i), []).append(i)
    ordered = sorted(
        clusters.values(),
        key=lambda idxs: (min(str(records[i].get("record_id")) for i in idxs), min(idxs)),
    )

    accounts = []
    account_of_core = {}
    for pos, idxs in enumerate(ordered, start=1):
        account = {
            "account_id": f"A_{pos:03d}",
            "legal_name": _legal_name([records[i] for i in idxs]),
            "record_ids": sorted(
                (records[i].get("record_id") for i in idxs), key=lambda v: str(v)
            ),
            "records": [records[i] for i in sorted(idxs, key=lambda i: str(records[i].get("record_id")))],
            "signals": [],
        }
        accounts.append(account)
        for i in idxs:
            account_of_core[i] = account

    # --- attach signals as probable evidence only (never merge cores) ---
    pan_of_account = {
        acc["account_id"]: set().union(
            *[{_pan(r)} if _pan(r) else set() for r in acc["records"]]
        )
        if acc["records"]
        else set()
        for acc in accounts
    }
    for sig_idx in range(n):
        if not signal[sig_idx]:
            continue
        sig = records[sig_idx]
        candidates = signal_pairs.get(sig_idx, [])
        best = None  # (sort key, core idx)
        for cor_idx in candidates:
            i, j = (min(sig_idx, cor_idx), max(sig_idx, cor_idx))
            info = infos[(i, j)]
            if info["blocked"]:
                continue
            acc = account_of_core.get(cor_idx)
            if acc is None:
                continue
            sig_pan = _pan(sig)
            acc_pans = pan_of_account[acc["account_id"]]
            label = _label_between(
                labels, sig.get("record_id"), records[cor_idx].get("record_id")
            )
            if label == "different":
                continue
            if label != "same":
                if info["probability"] < signal_probability:
                    continue
                if sig_pan and acc_pans and sig_pan not in acc_pans:
                    continue
            key = (
                0 if label == "same" else 1,
                -info["probability"],
                str(records[cor_idx].get("record_id")),
            )
            if best is None or key < best[0]:
                best = (key, cor_idx)
        if best is not None:
            account_of_core[best[1]]["signals"].append(sig)

    for acc in accounts:
        acc["signals"].sort(key=lambda r: str(r.get("record_id")))
    return accounts


# ---------------------------------------------------------------- review

def review_label(labels, a_id, b_id, label):
    """Return a new labels dict with (a_id, b_id) set to label, key normalized."""
    if label not in ("same", "different"):
        raise ValueError(f"label must be 'same' or 'different', got {label!r}")
    updated = dict(labels or {})
    updated.pop((b_id, a_id), None)
    key = (a_id, b_id) if str(a_id) <= str(b_id) else (b_id, a_id)
    updated[key] = label
    return updated


def _summary(record):
    rtype = _s(record.get("type")) or "record"
    name = _s(record.get("name"))
    extras = []
    if _s(record.get("gstin")):
        extras.append(f"GSTIN {_s(record.get('gstin'))}")
    if _s(record.get("email")):
        extras.append(_s(record.get("email")))
    if _s(record.get("pin")):
        extras.append(f"PIN {_s(record.get('pin'))}")
    text = f"{rtype}: {name}" if name else rtype
    if extras:
        text += f" ({', '.join(extras)})"
    return text


def review_queue(records, labels):
    """Undecided pairs just below the merge threshold, for human review."""
    if not records:
        return []
    records = list(records)
    labels = labels or {}
    signal = [_is_signal(r) for r in records]

    accounts = resolve(records, labels)
    account_of = {}
    for acc in accounts:
        for r in acc["records"]:
            account_of[r.get("record_id")] = acc["account_id"]

    queue = []
    for i, j in sorted(_candidate_pairs(records)):
        if signal[i] or signal[j]:
            continue
        a, b = records[i], records[j]
        if _label_between(labels, a.get("record_id"), b.get("record_id")):
            continue  # already decided by a human
        if account_of.get(a.get("record_id")) == account_of.get(b.get("record_id")):
            continue  # already merged
        info = _evidence_info(a, b)
        if info["blocked"] or info["probability"] < 0.50:
            continue
        if info["probability"] >= 0.90 and info["points"] >= 2:
            continue  # would have merged; not a review candidate
        lo, hi = (a, b) if str(a.get("record_id")) <= str(b.get("record_id")) else (b, a)
        queue.append(
            {
                "a": {
                    "record_id": lo.get("record_id"),
                    "type": lo.get("type"),
                    "summary": _summary(lo),
                },
                "b": {
                    "record_id": hi.get("record_id"),
                    "type": hi.get("type"),
                    "summary": _summary(hi),
                },
                "probability": round(info["probability"], 4),
                "points": info["points"],
                "evidence": {
                    "strong": info["strong"],
                    "weak": info["weak"],
                    "against": info["against"],
                },
            }
        )
    queue.sort(
        key=lambda item: (
            -item["probability"],
            str(item["a"]["record_id"]),
            str(item["b"]["record_id"]),
        )
    )
    return queue
