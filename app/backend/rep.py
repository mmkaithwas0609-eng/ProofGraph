"""What a rep needs next: who to approach, how their records were merged, and a fast search.

Three parts, all computed from the same store the rest of the API reads:

1. find(store, q)        Hybrid search in one pass: keyword (BM25 + exact identifiers),
                         semantic (name similarity that ignores word order, Pvt/Ltd, M/s) and
                         vector (character 3-gram vectors, cosine). No language model, so a
                         search takes milliseconds.
2. priority(store)       Who to approach first: recent and important customers. The top of
                         the list is then matched first: their merges are checked for false
                         merges before anyone else's.
3. merge_trace(store, id) Which rows were merged into a customer, in the order they joined,
                         and the exact clues that joined each one.
"""
from __future__ import annotations

import math
import re
import time
from collections import Counter

import numpy as np
from rapidfuzz import fuzz

import claims
import resolver
from ai import alerts as alerts_mod
from ai import learned
from common import normalise_name

# ---------------------------------------------------------------- weights (shown on the website)

W_KEYWORD, W_SEMANTIC, W_VECTOR = 0.45, 0.25, 0.30
VECTOR_DIMS = 2048
BM25_K1, BM25_B = 1.5, 0.75

W_IMPORTANCE, W_RECENCY, W_INTENT = 0.45, 0.40, 0.15
RECENCY_HALF_LIFE_DAYS = 30
INTENT = {"Tendering": 1.0, "Evaluating": 0.9, "Repeat due": 0.7, "Active buyer": 0.4, "Prospect": 0.1}
CHECK_FIRST = 20   # how many top accounts are matched and checked first

ACTIVE_TYPES = ("order", "enquiry", "session", "cart", "tender", "job")
TYPE_WORDS = {
    "order": "order", "enquiry": "enquiry", "session": "website visit", "cart": "cart",
    "gst": "GST record", "udyam": "Udyam registration", "tender": "GeM tender", "job": "job post",
    "import": "uploaded row",
}


def _digits(text: str) -> str:
    return re.sub(r"\D", "", text or "")


def _members(acc: dict) -> list[dict]:
    return acc["records"] + acc["signals"]


# ================================================================= 1. hybrid search

def _tokens(text: str) -> list[str]:
    return [t for t in re.split(r"[^a-z0-9]+", (text or "").lower()) if len(t) >= 2]


def _doc(acc: dict) -> str:
    parts = [acc["legal_name"]]
    for r in _members(acc):
        parts += [r.get("name", ""), r.get("gstin", ""), r.get("pan", ""), _digits(r.get("phone", ""))[-10:],
                  r.get("email", ""), r.get("pin", ""), r.get("district", ""), r.get("detail", ""),
                  " ".join(r.get("items") or [])]
    return " ".join(p for p in parts if p)


def _grams(text: str) -> list[str]:
    s = f" {normalise_name(text)} "
    return [s[i:i + 3] for i in range(len(s) - 2)]


def _vector(text: str) -> np.ndarray:
    v = np.zeros(VECTOR_DIMS, dtype=np.float32)
    for g, n in Counter(_grams(text)).items():
        v[hash(g) % VECTOR_DIMS] += 1.0 + math.log(n)
    norm = float(np.linalg.norm(v))
    return v / norm if norm else v


def _index(store) -> dict:
    """Built once per change to the data (store.revision) and reused by every search."""
    cached = getattr(store, "_rep_index", None)
    if cached and cached["revision"] == store.revision:
        return cached
    accs = store.accounts
    docs = [_tokens(_doc(a)) for a in accs]
    df = Counter(t for d in docs for t in set(d))
    n = len(docs) or 1
    idx = {
        "revision": store.revision,
        "accs": accs,
        "docs": [Counter(d) for d in docs],
        "lens": np.array([len(d) for d in docs], dtype=np.float32),
        "avg": float(np.mean([len(d) for d in docs])) if docs else 1.0,
        "idf": {t: math.log(1 + (n - c + 0.5) / (c + 0.5)) for t, c in df.items()},
        "names": [{normalise_name(a["legal_name"])} | {normalise_name(r["name"]) for r in a["records"] if r.get("name")}
                  for a in accs],
        "vectors": np.stack([_vector(a["legal_name"] + " " + " ".join(r.get("name", "") for r in a["records"]))
                             for a in accs]) if accs else np.zeros((0, VECTOR_DIMS), dtype=np.float32),
    }
    store._rep_index = idx
    return idx


def _identifier_hit(acc: dict, raw: str) -> str | None:
    """Exact identifiers win outright: GSTIN, PAN, phone, PIN, email domain."""
    compact = re.sub(r"\s", "", raw).upper()
    digits = _digits(raw)
    for r in _members(acc):
        if len(compact) >= 4 and r.get("gstin") and r["gstin"].startswith(compact):
            return "GSTIN"
        if len(compact) == 10 and r.get("pan") == compact:
            return "PAN"
        if len(digits) >= 6 and re.fullmatch(r"[+\d\s-]+", raw.strip()):
            if len(digits) == 6 and r.get("pin") == digits:
                return "PIN"
            if len(digits) >= 8 and digits[-10:] in _digits(r.get("phone", "")):
                return "phone"
        if "@" in raw or ("." in raw and " " not in raw.strip()):
            wanted = raw.lower().split("@")[-1].strip()
            if wanted and r.get("email") and wanted in r["email"].split("@")[-1]:
                return "email domain"
    return None


def _name_meaning(wanted: str, name: str) -> float:
    """0..1: whole-name similarity (any word order), or every typed word close to some word of the name."""
    whole = fuzz.token_set_ratio(wanted, name) / 100
    words = [w for w in wanted.split() if len(w) >= 3]
    if not words:
        return whole
    each = sum(max((fuzz.ratio(w, x) for x in name.split()), default=0) for w in words) / (100 * len(words))
    return max(whole, each)


def find(store, q: str, limit: int = 8) -> dict:
    start = time.perf_counter()
    q = (q or "").strip()
    if len(q) < 2:
        return {"query": q, "took_ms": 0, "weights": _weights(), "results": []}
    with store.lock:
        idx = _index(store)
        terms = _tokens(q)
        # keyword: BM25 over every field of every row of the customer
        bm25 = np.zeros(len(idx["accs"]), dtype=np.float32)
        for i, doc in enumerate(idx["docs"]):
            s = 0.0
            for t in terms:
                f = doc.get(t)
                if f:
                    s += idx["idf"].get(t, 0.0) * f * (BM25_K1 + 1) / (
                        f + BM25_K1 * (1 - BM25_B + BM25_B * idx["lens"][i] / idx["avg"]))
            bm25[i] = s
        top = float(bm25.max()) if len(bm25) else 0.0
        keyword = bm25 / top if top > 0 else bm25
        # vector: cosine between character 3-gram vectors (catches typos and joined words)
        vector = idx["vectors"] @ _vector(q) if len(idx["accs"]) else np.zeros(0)
        wanted = normalise_name(q)
        rows = []
        for i, acc in enumerate(idx["accs"]):
            ident = _identifier_hit(acc, q)
            kw = 1.0 if ident else float(keyword[i])
            # semantic: the name means the same thing even if written differently
            sem = max((_name_meaning(wanted, n) for n in idx["names"][i] if n), default=0.0) if wanted else 0.0
            vec = max(0.0, float(vector[i]))
            score = W_KEYWORD * kw + W_SEMANTIC * sem + W_VECTOR * vec
            if ident or kw > 0 or sem >= 0.75 or vec >= 0.55:
                rows.append((score, i, ident, kw, sem, vec))
        rows.sort(key=lambda r: (-r[0], idx["accs"][r[1]]["account_id"]))
        results = []
        for score, i, ident, kw, sem, vec in rows[:limit]:
            acc = idx["accs"][i]
            info = store.info[acc["account_id"]]
            signals = {"keyword": round(kw, 3), "semantic": round(sem, 3), "vector": round(vec, 3)}
            best = ident or max(signals, key=lambda k: signals[k] * {"keyword": W_KEYWORD, "semantic": W_SEMANTIC,
                                                                      "vector": W_VECTOR}[k])
            results.append({
                "account_id": acc["account_id"], "name": acc["legal_name"], "district": info["district"],
                "identity_state": info["identity_state"], "records": len(_members(acc)),
                "score": round(score, 3), "signals": signals, "matched_on": best,
            })
    return {"query": q, "took_ms": round((time.perf_counter() - start) * 1000, 1), "weights": _weights(),
            "results": results}


def _weights() -> dict:
    return {"keyword": W_KEYWORD, "semantic": W_SEMANTIC, "vector": W_VECTOR}


# ================================================================= 2. priority

def _last_activity(acc: dict) -> tuple[int | None, str | None]:
    active = [r for r in _members(acc) if r["type"] in ACTIVE_TYPES]
    if not active:
        return None, None
    r = min(active, key=lambda r: r["days_ago"])
    return r["days_ago"], TYPE_WORDS.get(r["type"], r["type"])


def _lead_strength(acc: dict) -> float:
    """For buyers with no orders yet: live tenders, hiring, and a registered activity close to drones."""
    s = 0.0
    tenders = [r for r in acc["signals"] if r["type"] == "tender" and r["days_ago"] <= 60]
    if tenders:
        s += 3 + 0.1 * min(len(tenders), 20)
    if any(r["type"] == "job" and r["days_ago"] <= 90 for r in acc["signals"]):
        s += 2
    for r in acc["records"]:
        detail = r.get("detail") or ""
        if "NIC 3030" in detail:
            s += 2
            break
        if any(code in detail for code in ("NIC 2651", "NIC 2610", "NIC 2710", "NIC 2720")):
            s += 1
            break
    return s


def _why(stage: str, days: int | None, kind: str | None, value: int, acc: dict) -> list[str]:
    out = []
    if value:
        out.append(f"₹{value:,.0f} bought so far")
    tenders = [r for r in acc["signals"] if r["type"] == "tender" and r["days_ago"] <= 60]
    if tenders:
        newest = min(r["days_ago"] for r in tenders)
        out.append(f"{len(tenders)} live tender{'s' if len(tenders) > 1 else ''}, newest {newest} day{'s' if newest != 1 else ''} ago")
    if days is not None:
        out.append(f"last {kind} {days} day{'s' if days != 1 else ''} ago")
    if stage == "Repeat due":
        out.append("reorder is due")
    return out


def _merge_status(store, acc: dict, model) -> dict:
    hit = alerts_mod._find(acc, store.labels, model)
    info = store.info[acc["account_id"]]
    rows = len(acc["records"])
    if hit:
        alert = alerts_mod._alert(store, acc, hit, model)
        return {"state": "false_merge", "label": "Possible false merge", "alert_id": alert["id"],
                "detail": alert["title"], "rows": rows}
    if rows > 1 and info["identity_state"] != "Confirmed":
        return {"state": "check", "label": "Check the merge", "alert_id": None,
                "detail": f"{info['identity_state']} identity" + (f", weakest link {info['confidence']:.0%}" if info["confidence"] is not None else ""),
                "rows": rows}
    return {"state": "safe", "label": "Merge looks right" if rows > 1 else "Single record", "alert_id": None,
            "detail": None, "rows": rows}


def _ranking(store) -> list[dict]:
    """Every customer with a priority score, best first. Worked out once per change to the data."""
    cached = getattr(store, "_rep_ranking", None)
    if cached and cached[0] == store.revision:
        return cached[1]
    values = sorted(store.info[a["account_id"]]["value"] for a in store.accounts if store.info[a["account_id"]]["value"])
    strengths = {a["account_id"]: _lead_strength(a) for a in store.accounts}
    top_strength = max(strengths.values(), default=0) or 1.0
    ranked = []
    for acc in store.accounts:
        info = store.info[acc["account_id"]]
        value = info["value"]
        # importance: where the customer's spend sits among all customers (0..1); buyers with
        # no orders yet use their tender, hiring and activity strength instead
        value_pct = (sum(1 for v in values if v <= value) / len(values)) if value and values else 0.0
        importance = max(value_pct, 0.8 * strengths[acc["account_id"]] / top_strength)
        days, kind = _last_activity(acc)
        recency = 0.5 ** (days / RECENCY_HALF_LIFE_DAYS) if days is not None else 0.0
        stage = claims.stage(acc)
        intent = INTENT.get(stage, 0.1)
        score = 100 * (W_IMPORTANCE * importance + W_RECENCY * recency + W_INTENT * intent)
        ranked.append({
            "account_id": acc["account_id"], "name": acc["legal_name"], "district": info["district"],
            "stage": stage, "priority": round(score, 1),
            "parts": {"importance": round(importance, 3), "recency": round(recency, 3), "intent": intent},
            "why": _why(stage, days, kind, value, acc), "value_inr": value,
            "top_gap": (claims.build_gap(acc)["items"] or [None])[0],
            "identity_state": info["identity_state"],
        })
    ranked.sort(key=lambda r: (-r["priority"], r["account_id"]))
    for i, r in enumerate(ranked, start=1):
        r["rank"] = i
    store._rep_ranking = (store.revision, ranked)
    return ranked


def priority(store, limit: int = 30) -> dict:
    start = time.perf_counter()
    with store.lock:
        cached = getattr(store, "_rep_priority", None)
        if cached and cached[0] == (store.revision, limit):
            return {**cached[1], "took_ms": round((time.perf_counter() - start) * 1000, 1), "cached": True}
        ranked = [dict(r) for r in _ranking(store) if r["priority"] > 0][:limit]
        # match the most important customers first: check their merges before anyone else's
        check_start = time.perf_counter()
        model = learned.model(store)
        for r in ranked[:CHECK_FIRST]:
            r["merge"] = _merge_status(store, store.by_id[r["account_id"]], model)
        checked_ms = round((time.perf_counter() - check_start) * 1000, 1)
        for r in ranked:
            r.setdefault("merge", None)
        out = {
            "took_ms": round((time.perf_counter() - start) * 1000, 1), "checked_first": min(CHECK_FIRST, len(ranked)),
            "checked_ms": checked_ms, "cached": False,
            "formula": {"importance": W_IMPORTANCE, "recency": W_RECENCY, "intent": W_INTENT,
                        "recency_half_life_days": RECENCY_HALF_LIFE_DAYS, "intent_by_stage": INTENT},
            "accounts": ranked,
        }
        store._rep_priority = ((store.revision, limit), out)
        return out


# ================================================================= 2b. what an upload did

ANALYSIS_COLUMNS = [
    ("line", "Line in file"), ("record_id", "Row id"), ("name", "Company name in file"), ("gstin", "GSTIN"),
    ("phone", "Phone"), ("pin", "PIN"), ("result", "Result"), ("customer", "Customer"), ("account_id", "Customer id"),
    ("joined_by", "Joined by"), ("probability", "Match probability"), ("priority", "Priority (0-100)"),
    ("rank", "Priority rank"), ("stage", "Stage"), ("why", "Why this priority"), ("merge_check", "Merge check"),
    ("alert", "False-merge alert"), ("check_order", "Checked in priority order"),
]


def upload_analysis(store, import_id: str) -> dict | None:
    """Every row of one upload: which customer it joined and why, that customer's priority, and the
    merge check. Customers touched by the upload are checked in priority order, most important first."""
    start = time.perf_counter()
    with store.lock:
        imp = next((i for i in store.imports() if i["import_id"] == import_id), None)
        if imp is None:
            return None
        prefix = import_id + ":"
        mine = sorted((r for r in store.recs if str(r.get("origin_id", "")).startswith(prefix)),
                      key=lambda r: int(str(r["origin_id"]).split(":")[1]))
        mine_ids = {r["record_id"] for r in mine}
        ranking = {r["account_id"]: r for r in _ranking(store)}
        touched = {store.account_of.get(r["record_id"]) for r in mine} - {None}
        model = learned.model(store)
        checks, order = {}, 0
        for aid in sorted(touched, key=lambda a: ranking[a]["rank"] if a in ranking else 10 ** 9):
            order += 1
            checks[aid] = {**_merge_status(store, store.by_id[aid], model), "order": order}
        rows = []
        for r in mine:
            aid = store.account_of.get(r["record_id"])
            acc = store.by_id.get(aid) if aid else None
            others = [m for m in (_members(acc) if acc else []) if m["record_id"] not in mine_ids]
            best = None
            for m in others:
                info = resolver._evidence_info(r, m)
                p = 0.0 if info["blocked"] else info["probability"]
                if best is None or p > best[0]:
                    best = (p, m, info)
            if not acc:
                result, joined_by, p = "Not matched", "", None
            elif others and best and best[0] > 0:
                clues = [x["text"] for x in best[2]["parts"] if x["weight"] > 0]
                result = "Joined existing customer"
                joined_by = f"{clues[0] if clues else 'other rows of this customer'} (with {best[1]['record_id']})"
                p = round(best[0], 4)
            elif others:
                result, joined_by, p = "Joined existing customer", "through other rows of this customer", None
            else:
                result, joined_by, p = "New customer", "", None
            rank = ranking.get(aid, {})
            check = checks.get(aid, {})
            rows.append({
                "line": int(str(r["origin_id"]).split(":")[1]), "record_id": r["record_id"], "name": r.get("name") or "",
                "gstin": r.get("gstin") or "", "phone": r.get("phone") or "", "pin": r.get("pin") or "",
                "result": result, "customer": acc["legal_name"] if acc else "", "account_id": aid or "",
                "joined_by": joined_by, "probability": p, "priority": rank.get("priority"), "rank": rank.get("rank"),
                "stage": rank.get("stage", ""), "why": "; ".join(rank.get("why") or []),
                "merge_check": check.get("label", ""), "merge_state": check.get("state", ""),
                "alert": check.get("detail", "") if check.get("state") == "false_merge" else "",
                "alert_id": check.get("alert_id"), "check_order": check.get("order"),
            })
        customers = sorted(({"account_id": a, "name": store.by_id[a]["legal_name"], **{k: ranking[a][k] for k in
                             ("priority", "rank", "stage", "why")}, "merge": checks[a],
                             "rows_from_file": sum(1 for x in rows if x["account_id"] == a)}
                            for a in touched if a in ranking), key=lambda c: c["rank"])
        return {
            "import_id": import_id, "file_name": imp["file_name"], "record_type": imp["record_type"],
            "created_at": imp["created_at"], "rows_in": imp["rows_in"], "rows_skipped": imp["rows_skipped"],
            "summary": {
                "rows": len(rows),
                "joined_existing": sum(1 for x in rows if x["result"] == "Joined existing customer"),
                "new_customers": len({x["account_id"] for x in rows if x["result"] == "New customer"}),
                "customers": len(customers),
                "false_merges": sum(1 for c in customers if c["merge"]["state"] == "false_merge"),
                "to_check": sum(1 for c in customers if c["merge"]["state"] == "check"),
            },
            "customers": customers, "rows": rows,
            "took_ms": round((time.perf_counter() - start) * 1000, 1),
        }


def analysis_table(data: dict) -> tuple[list[str], list[list]]:
    """The rows of an upload analysis as a plain table (for the CSV and Excel downloads)."""
    head = [label for _, label in ANALYSIS_COLUMNS]
    body = [["" if r.get(k) is None else r.get(k) for k, _ in ANALYSIS_COLUMNS] for r in data["rows"]]
    return head, body


# ================================================================= 3. merge trace

def _row(r: dict) -> dict:
    return {
        "record_id": r["record_id"], "type": r["type"], "source": TYPE_WORDS.get(r["type"], r["type"]),
        "name": r.get("name") or "", "gstin": r.get("gstin") or "", "pan": r.get("pan") or "",
        "phone": r.get("phone") or "", "email": r.get("email") or "", "pin": r.get("pin") or "",
        "district": r.get("district") or "", "days_ago": r.get("days_ago"),
    }


def merge_trace(store, account_id: str) -> dict | None:
    with store.lock:
        acc = store.by_id.get(account_id)
        if acc is None:
            return None
        core = sorted(acc["records"], key=lambda r: (-claims._meta(r)[0], r["days_ago"], r["record_id"]))
        joined, steps = [], []
        if core:
            joined.append(core[0])
            steps.append({**_row(core[0]), "step": 1, "joined_to": None, "probability": None, "clues": [],
                          "how": "first row: the most reliable source"})
        rest = core[1:]
        # Prim's algorithm: each next row is the one with the strongest link to the rows already joined
        while rest:
            best = None
            for r in rest:
                for j in joined:
                    label = resolver._label_between(store.labels, r["record_id"], j["record_id"])
                    info = resolver._evidence_info(r, j)
                    p = 0.99 if label == "same" else (0.0 if info["blocked"] else info["probability"])
                    if best is None or p > best[0]:
                        best = (p, r, j, info, label)
            p, r, j, info, label = best
            clues = ["a person confirmed they are the same"] if label == "same" else [x["text"] for x in info["parts"] if x["weight"] > 0]
            against = [x["text"] for x in info["parts"] if x["weight"] < 0]
            steps.append({**_row(r), "step": len(steps) + 1, "joined_to": j["record_id"], "probability": round(p, 4),
                          "clues": clues, "against": against,
                          "how": clues[0] if clues else "joined through other rows of this customer"})
            joined.append(r)
            rest.remove(r)
        signals = [{**_row(s), "how": "activity linked by name or website session"} for s in
                   sorted(acc["signals"], key=lambda s: s["days_ago"])]
        info = store.info[account_id]
        return {"account_id": account_id, "name": acc["legal_name"], "identity_state": info["identity_state"],
                "confidence": info["confidence"], "rows": steps, "activity": signals,
                "merged_rows": len(steps), "activity_rows": len(signals)}
