"""W1 - show how each score is made: one pair's match score, one fact's confidence, and the pipeline.

Nothing here scores anything itself. The clue list comes from resolver._evidence_info
and the fact numbers from claims.py, so these pages cannot drift from the real engine.
"""
from __future__ import annotations

from functools import lru_cache

import claims
import resolver
import search
from ai import learned
from common import normalise_name

BIAS = -6.0          # two random records are almost never the same company
MERGE_P, MERGE_POINTS = 0.90, 2

# Every clue the resolver knows, in the order the Scoring Lab lists them.
CLUES = (
    ("gstin", "Same GSTIN", 9.0, 1.0),
    ("pan", "Same PAN", 7.0, 1.0),
    ("login", "Signed-in session, same company email", 9.0, 2.0),
    ("exact_name", "Same exact cleaned name", 8.0, 1.5),
    ("phone", "Same phone", 6.0, 1.0),
    ("domain", "Same company email domain", 5.0, 1.0),
    ("name_96", "Name similarity 0.96 or more", 5.0, 1.0),
    ("name_90", "Name similarity 0.90 to 0.96", 3.0, 0.5),
    ("pin", "Same PIN code", 1.5, 0.5),
    ("district", "Same district", 1.0, 0.5),
    ("contact", "Same contact person", 2.0, 0.5),
    ("ip", "Shared IP address", 2.0, 0.0),
    ("name_low", "Very different names (under 0.70)", -4.0, 0.0),
    ("pan_conflict", "Different PAN", -12.0, 0.0),
)
CLUE_LABEL = {key: label for key, label, _, _ in CLUES}


# ------------------------------------------------------------------ match score

def _card(store, record: dict) -> dict:
    return {
        "record_id": record["record_id"], "type": record["type"], "name": record["name"],
        "clean_name": normalise_name(record["name"]), "gstin": record["gstin"], "pan": resolver._pan(record),
        "phone": _hide(resolver._phone(record)), "email": _hide(record["email"]), "pin": record["pin"], "district": record["district"],
        "ip": record["ip"], "days_ago": record["days_ago"], "account_id": store.account_of.get(record["record_id"]),
    }


def _hide(value: str) -> str:
    return mask(value) if value else ""


def _detail(part: dict, record: dict) -> str:
    """The resolver's own words, with the phone or mailbox inside them masked."""
    text = part["text"]
    for secret in (resolver._phone(record), record["email"]):
        if secret:
            text = text.replace(secret, mask(secret))
    return text


def _decision(info: dict, label: str | None, signal: bool) -> tuple[str, str]:
    if label == "different":
        return "blocked", "A rep said these are different companies."
    if label == "same":
        return "merge", "A rep confirmed these are the same company."
    if info["blocked"]:
        return "blocked", "Different PANs: two legal companies never merge, whatever else matches."
    if signal:
        return "signal", "Tenders, job posts and anonymous sessions attach as evidence. They never merge records."
    if info["probability"] >= MERGE_P and info["points"] >= MERGE_POINTS:
        return "merge", f"p is at least {MERGE_P:.2f} and there are at least {MERGE_POINTS} independent points."
    if info["probability"] >= MERGE_P:
        return "review", f"p is high enough, but {info['points']:g} points is under {MERGE_POINTS}. A person decides."
    if info["probability"] >= 0.50:
        return "review", f"p is between 0.50 and {MERGE_P:.2f}. A person decides."
    return "separate", "Too little evidence that these are the same company."


def pair(store, a_id: str, b_id: str) -> dict | None:
    with store.lock:
        a, b = store.rec_by_id.get(a_id), store.rec_by_id.get(b_id)
        if a is None or b is None or a_id == b_id:
            return None
        info = resolver._evidence_info(a, b)
        fired = {p["clue"]: p for p in info["parts"]}
        model = learned.model(store)
        clues = [{
            "clue": key, "label": label, "present": key in fired,
            "detail": _detail(fired[key], a) if key in fired else "",
            "hand_weight": fired[key]["weight"] if key in fired else weight,
            "learned_weight": (round(model["weights"][key], 3) if model and key in model["weights"] else None),
            "points": fired[key]["points"] if key in fired else points,
        } for key, label, weight, points in CLUES]
        signal = resolver._is_signal(a) or resolver._is_signal(b)
        decision, why = _decision(info, resolver._label_between(store.labels, a_id, b_id), signal)
        out = {
            "a": _card(store, a), "b": _card(store, b), "clues": clues,
            "bias": BIAS, "z": round(info["score"] + BIAS, 4), "p": info["probability"], "points": info["points"],
            "blocked": info["blocked"], "decision": decision, "why": why,
            "same_account": store.account_of.get(a_id) == store.account_of.get(b_id),
            "gate": {"probability": MERGE_P, "points": MERGE_POINTS},
            "learned": None,
        }
        if model:
            z, p = learned.score(model, info)
            out["learned"] = {
                "bias": round(model["intercept"], 3), "z": round(z, 4), "p": p,
                "train_pairs": model["train_pairs"], "test": model["test"], "lambda": model["lambda"],
                "rep_labels": model["rep_labels"],
            }
        return out


def presets(store) -> list[dict]:
    """Pairs worth showing, found in whatever data is loaded. Cached per data change."""
    with store.lock:
        cached = getattr(store, "_presets", None)
        if cached and cached[0] == store.revision:
            return cached[1]
        wanted = (
            ("worked", "Worked example", "Same phone and a one-letter typo: z = 5, just enough to merge.",
             lambda c, i: c == {"phone", "name_96"}),
            ("gstin", "Same GSTIN", "Several strong clues agree.",
             lambda c, i: "gstin" in c and "exact_name" in c and i["points"] >= 4),
            ("states", "Two states, one PAN", "Different GSTINs, but one legal company.",
             lambda c, i: "pan" in c and "gstin" not in c and "phone" not in c and i["probability"] >= MERGE_P),
            ("sisters", "Sister companies", "One phone and a similar name fool the score. This is what alerts are for.",
             lambda c, i: {"phone", "name_90"} <= c and "domain" not in c and "gstin" not in c and "pan" not in c
             and not i["blocked"] and i["points"] >= MERGE_POINTS),
            ("blocked", "Blocked by PAN", "Name and phone match, but the PANs differ.",
             lambda c, i: i["blocked"] and "phone" in c and "exact_name" in c),
            ("review", "Too close to call", "High score, too few independent points.",
             lambda c, i: not i["blocked"] and i["probability"] >= 0.5 and not (i["probability"] >= MERGE_P and i["points"] >= 2)),
            ("office", "Same office only", "One shared IP address proves nothing.",
             lambda c, i: "ip" in c and i["probability"] < 0.2 and not i["blocked"]),
        )
        recs = [r for r in store.recs if not resolver._is_signal(r)]
        found: dict[str, dict] = {}
        for i, j in sorted(resolver._candidate_pairs(recs), reverse=True):
            info = resolver._evidence_info(recs[i], recs[j])
            clues = {p["clue"] for p in info["parts"]}
            for key, title, note, test in wanted:
                if key not in found and test(clues, info):
                    found[key] = {"key": key, "title": title, "note": note,
                                  "a": recs[i]["record_id"], "b": recs[j]["record_id"]}
            if len(found) == len(wanted):
                break
        if "office" not in found:      # two records that share an address need not share a blocking key
            by_ip: dict[str, dict] = {}
            for r in recs:
                other = by_ip.setdefault(r["ip"], r) if r["ip"] else r
                if other is not r and resolver._evidence_info(other, r)["probability"] < 0.2:
                    title, note = next((t, n) for k, t, n, _ in wanted if k == "office")
                    found["office"] = {"key": "office", "title": title, "note": note,
                                       "a": other["record_id"], "b": r["record_id"]}
                    break
        out = [found[key] for key, *_ in wanted if key in found]
        store._presets = (store.revision, out)
        return out


def find_records(store, q: str = "", limit: int = 12) -> list[dict]:
    """Records for the pair picker, by id, name or GSTIN."""
    text, clean = q.strip().lower(), normalise_name(q)
    out = []
    with store.lock:
        for r in store.recs:
            if text and not (text in r["record_id"].lower() or text in r["name"].lower()
                             or (clean and clean in normalise_name(r["name"])) or text in r["gstin"].lower()):
                continue
            out.append({"record_id": r["record_id"], "type": r["type"], "name": r["name"], "district": r["district"]})
            if len(out) >= limit:
                break
    return out


# ------------------------------------------------------------------ confidence of a fact

def _claims_of(store, account_id: str, days_ahead: int) -> tuple[dict, list[dict]] | None:
    acc = store.by_id.get(account_id)
    if acc is None:
        return None
    view = search._shift(acc, max(0, days_ahead))
    found = claims.build_claims(view) + search._extra_claims(view)
    order = search.FACT_ORDER
    found.sort(key=lambda c: (order.index(c["fact"]) if c["fact"] in order else 99, c["value"]))
    return view, found


def _shown(claim: dict) -> str:
    return mask(claim["value"]) if claim["pii"] else claim["value"]


def mask(value: str) -> str:
    """Personal data is never sent to these pages in full."""
    if "@" in value:
        local, domain = value.split("@", 1)
        return f"{local[:1]}•••@{domain}"
    return f"{value[:2]}••••{value[-2:]}" if len(value) > 5 else "•••"


def fact(store, account_id: str, fact_name: str = "", days_ahead: int = 0, index: int | None = None) -> dict | None:
    """One fact and every source behind it. With no fact named, the one with the most sources."""
    with store.lock:
        got = _claims_of(store, account_id, days_ahead)
        if got is None:
            return None
        view, found = got
        if not found:
            return None
        listing = [{"index": n, "fact": c["fact"], "value": _shown(c), "confidence": round(c["confidence"], 4),
                    "state": c["state"], "sources": len(c["sources"])} for n, c in enumerate(found)]
        if index is not None and 0 <= index < len(found):
            pick = index
        else:
            same = [n for n, c in enumerate(found) if c["fact"].lower() == fact_name.strip().lower()]
            if fact_name and not same:
                return None
            pick = max(same or range(len(found)), key=lambda n: (len(found[n]["sources"]), found[n]["confidence"]))
        claim = found[pick]
        records = {r["record_id"]: r for r in view["records"] + view["signals"]}
        sources = [records[s["record_id"]] for s in claim["sources"]]
        counted = {r["record_id"] for r in claims._freshest(sources).values()}
        rows = []
        for r in sources:
            reliability, half_life, stale_after = claims._meta(r)
            rows.append({
                "record_id": r["record_id"], "type": r["type"], "age_days": claims._age(r), "origin": str(r["origin_id"]),
                "reliability": reliability, "half_life": half_life, "stale_after": stale_after,
                "freshness": claims._freshness(r), "strength": reliability * claims._freshness(r),
                "counted": r["record_id"] in counted, "stale": claims._age(r) > stale_after,
            })
        rows.sort(key=lambda s: -s["strength"])
        return {
            "account_id": account_id, "account_name": view["legal_name"], "days_ahead": max(0, days_ahead),
            "index": pick, "fact": claim["fact"], "value": _shown(claim), "pii": claim["pii"],
            "sources": rows, "confidence": claim["confidence"], "state": claim["state"],
            "signal_only": all(claims._is_signal(r) for r in sources), "facts": listing,
        }


# ------------------------------------------------------------------ pipeline

FIELDS = ("company_name", "gstin", "pan", "phone", "email", "pin")


@lru_cache(maxsize=8192)
def _cleaned(field: str, value: str) -> str:
    if field == "company_name":
        return normalise_name(value)
    if field == "phone":
        return resolver._phone({"phone": value})
    return value.strip().lower() if field == "email" else value.strip().upper()


def pipeline(store, account_id: str | None = None) -> dict | None:
    """The count at each step for the whole dataset, and the same steps for one company."""
    with store.lock:
        cached = getattr(store, "_pipeline", None)
        if cached is None or cached[0] != store.revision:
            cached = (store.revision, _count_steps(store))
            store._pipeline = cached
        acc = store.by_id.get(account_id) if account_id else _showcase(store)
        if acc is None:
            return None
        return {**cached[1], "example": _trace(store, acc)}


def _count_steps(store) -> dict:
    core = [r for r in store.recs if not resolver._is_signal(r)]
    pairs = resolver._candidate_pairs(core)
    joined = blocked = review = 0
    for i, j in pairs:
        info = resolver._evidence_info(core[i], core[j])
        blocked += info["blocked"]
        joined += not info["blocked"] and info["probability"] >= MERGE_P and info["points"] >= MERGE_POINTS
    review = len(store.review)
    spellings = {r["name"] for r in core if r["name"]}
    total_claims = sum(len(claims.build_claims(a)) + len(search._extra_claims(a)) for a in store.accounts)
    by_type: dict[str, int] = {}
    for r in store.recs:
        by_type[r["type"]] = by_type.get(r["type"], 0) + 1
    n = len(core)
    return {
        "steps": {
            "collected": len(store.recs), "signals": len(store.recs) - n,
            "cleaned": len({normalise_name(s) for s in spellings} - {""}), "spellings": len(spellings),
            "possible_pairs": n * (n - 1) // 2, "candidate_pairs": len(pairs),
            "merged": joined, "blocked_by_pan": blocked, "sent_to_review": review,
            "accounts": len(store.accounts), "claims": total_claims,
        },
        "by_type": by_type,
        "match_rate": store.metrics["proofgraph"]["match_rate"],
        "false_merge_rate": store.metrics["proofgraph"]["false_merge_rate"],
    }


def _showcase(store) -> dict | None:
    """A company whose records look different and come from many sources: the best one to walk through."""
    def interest(acc):
        recs = acc["records"]
        return (min(len({r["type"] for r in recs}), 5) + min(len({r["name"] for r in recs if r["name"]}), 4)
                - abs(len(recs) - 6) * 0.5 + (1 if acc["signals"] else 0))
    return max(store.accounts, key=lambda a: (interest(a), a["account_id"]), default=None)


def _trace(store, acc: dict) -> dict:
    ids = {r["record_id"] for r in acc["records"] + acc["signals"]}
    rows = [r for r in store.rows if r["record_id"] in ids][:10]
    recs = acc["records"]
    links, compared = [], 0
    for i, a in enumerate(recs):
        for b in recs[i + 1:]:
            compared += 1
            info = resolver._evidence_info(a, b)
            if not info["blocked"] and info["probability"] >= MERGE_P and info["points"] >= MERGE_POINTS:
                links.append({"a": a["record_id"], "b": b["record_id"], "p": round(info["probability"], 4),
                              "points": info["points"], "clues": [CLUE_LABEL[p["clue"]] for p in info["parts"] if p["weight"] > 0]})
    found = claims.build_claims(acc) + search._extra_claims(acc)
    found.sort(key=lambda c: -c["confidence"])
    return {
        "account_id": acc["account_id"], "name": acc["legal_name"],
        "raw": [{
            "record_id": r["record_id"], "type": store.rec_by_id[r["record_id"]]["type"],
            "fields": {f: (mask(r.get(f) or "") if f in ("phone", "email") and r.get(f) else r.get(f) or "") for f in FIELDS},
            "clean_name": _cleaned("company_name", r.get("company_name") or ""),
        } for r in rows],
        "pairs_compared": compared, "links": sorted(links, key=lambda x: -x["p"])[:12], "links_total": len(links),
        "claims": [{"fact": c["fact"], "value": _shown(c), "confidence": round(c["confidence"], 4), "state": c["state"],
                    "sources": len(c["sources"])} for c in found[:8]],
        "claims_total": len(found),
    }
