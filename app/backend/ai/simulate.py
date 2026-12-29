"""W1 - the Simulator: make a small messy dataset, resolve it with chosen settings, score it.

Everything happens in memory with the same resolver, claims and metrics as the real app.
Nothing is stored, so judges can break things freely. A run is described completely by its
settings, so the same settings always give the same result.
"""
from __future__ import annotations

import datetime as dt
import random

import claims
import generator
import metrics as m1
import resolver
import search
from common import pin_district
from db import adapt, display_name, district_of, fast_evaluate, order_value

AS_OF = generator.BASE_DATE + dt.timedelta(days=1)
EVENTS = {"order": "New order", "session": "Web session", "tender": "Tender published"}
BENCHMARK_SEEDS = range(1, 16)


def _dataset(seed: int, companies: int, noise: float, shared_ips: float, events: list[str]) -> tuple[list[dict], list[dict]]:
    rows, truth = generator.make_dataset(seed, companies, noise)
    company = {t["record_id"]: t["company_id"] for t in truth}
    rng = random.Random(seed * 7919 + 1)
    address = {}
    for n, cid in enumerate(sorted(set(company.values())), start=1):
        address[cid] = rng.choice(generator.SHARED_IPS) if rng.random() < shared_ips else f"10.99.{n // 250}.{n % 250 + 1}"
    for r in rows:
        r["ip_address"] = address[company[r["record_id"]]]

    customers = [r for r in rows if r["record_type"] == "gst" and company[r["record_id"]].startswith("C")]
    for n, kind in enumerate(events, start=1):   # a live event is a new record for an existing customer
        base = random.Random(seed * 104729 + n).choice(customers)
        rid = f"EV{n:03d}"
        row = {**base, "record_id": rid, "record_type": kind, "source_id": f"LIVE-{n}", "pan": "",
               "interaction_date": generator.BASE_DATE.isoformat()}
        if kind == "session":
            row.update(company_name="", gstin="", phone="", email=base["email"] and f"buyer@{base['email_domain']}")
        elif kind == "order":
            row.update(company_name=generator.noisy_name(base["company_name"], random.Random(n), noise))
        rows.append(row)
        truth.append({"record_id": rid, "company_id": company[base["record_id"]]})
    return rows, truth


def _records(rows: list[dict], pin_typo: bool) -> list[dict]:
    recs = [adapt(r, AS_OF) for r in rows]
    if not pin_typo:       # without typo tolerance, a PIN that is not in the directory counts for nothing
        for r in recs:
            if r["pin"] and pin_district(r["pin"], allow_typo=False) is None:
                r["pin"] = ""
    return recs


def _resolve(recs: list[dict], labels: dict, s: dict) -> list[dict]:
    return resolver.resolve(recs, labels, use_pan_linking=s["pan_linking"], use_normalisation=s["normalise"],
                            merge_probability=s["merge_threshold"], signal_probability=s["probable_threshold"],
                            guard=s["guard"])


def _score(rows: list[dict], truth: list[dict], accounts: list[dict]) -> dict:
    prediction = {r["record_id"]: a["account_id"] for a in accounts for r in a["records"] + a["signals"]}
    for r in rows:
        prediction.setdefault(r["record_id"], "solo-" + r["record_id"])
    return fast_evaluate(rows, truth, prediction, max_errors=200)


def _side(result: dict) -> dict:
    return {k: result[k] for k in ("match_rate", "false_merge_rate", "tp", "fp", "fn")}


def _review(recs: list[dict], labels: dict, accounts: list[dict], s: dict) -> list[dict]:
    account_of = {r["record_id"]: a["account_id"] for a in accounts for r in a["records"]}
    core = [r for r in recs if not resolver._is_signal(r)]
    out = []
    for i, j in resolver._candidate_pairs(core):
        a, b = core[i], core[j]
        if resolver._label_between(labels, a["record_id"], b["record_id"]) or account_of.get(a["record_id"]) == account_of.get(b["record_id"]):
            continue
        info = resolver._evidence_info(a, b, s["pan_linking"], s["normalise"], s["guard"])
        if info["blocked"] or info["probability"] < s["probable_threshold"]:
            continue
        out.append(_pair(a, b, info))
    out.sort(key=lambda q: (-q["probability"], q["a"]["record_id"], q["b"]["record_id"]))
    return out


def _pair(a: dict, b: dict, info: dict) -> dict:
    brief = lambda r: {"record_id": r["record_id"], "type": r["type"], "name": r["name"], "gstin": r["gstin"], "pin": r["pin"]}
    return {"a": brief(a), "b": brief(b), "probability": round(0.0 if info["blocked"] else info["probability"], 3),
            "points": info["points"], "blocked": info["blocked"], "reasons": info["reasons"]}


def _brief(acc: dict, days_ahead: int) -> dict:
    view = search._shift(acc, days_ahead)
    found = claims.build_claims(view) + search._extra_claims(view)
    order = search.FACT_ORDER
    found.sort(key=lambda c: (order.index(c["fact"]) if c["fact"] in order else 99, c["value"]))
    gap = claims.build_gap(view)
    orders = [r for r in acc["records"] if r["type"] == "order"]
    return {
        "stage": claims.stage(view), "value_inr": sum(order_value(r) for r in orders),
        "pitch": {"items": gap["items"][:2], "reason": gap["reason"], "timing": gap["timing"]},
        "claims": [{"fact": c["fact"], "value": c["value"], "state": c["state"], "confidence": round(c["confidence"], 3),
                    "pii": c["pii"],
                    "sources": [{"type": s["type"], "days_ago": s["days_ago"], "reliability": s["reliability"],
                                 "freshness": round(s["freshness"], 3)} for s in c["sources"]]} for c in found],
    }


def run(s: dict) -> dict:
    rows, truth = _dataset(s["seed"], s["companies"], s["noise"], s["shared_ips"], s["events"])
    recs = _records(rows, s["pin_typo"])
    known = {r["record_id"] for r in recs}
    labels: dict = {}
    for a_id, b_id, label in s["labels"]:
        if a_id in known and b_id in known and a_id != b_id:
            labels = resolver.review_label(labels, a_id, b_id, label)
    accounts = _resolve(recs, labels, s)
    result = _score(rows, truth, accounts)
    naive = fast_evaluate(rows, truth, m1.naive_resolve(rows))
    company = {t["record_id"]: t["company_id"] for t in truth}
    by_id = {r["record_id"]: r for r in recs}
    review = _review(recs, labels, accounts, s)
    waiting = {(q["a"]["record_id"], q["b"]["record_id"]) for q in review}

    clusters = []
    for acc in accounts:
        core = {company[r["record_id"]] for r in acc["records"]}
        clusters.append({
            "account_id": acc["account_id"], "name": display_name(acc) or acc["legal_name"] or "Unnamed",
            "district": district_of(acc), "companies": len(core),
            "records": [{"record_id": r["record_id"], "type": r["type"], "name": r["name"], "days_ago": r["days_ago"],
                         "signal": r in acc["signals"]} for r in acc["records"] + acc["signals"]],
            **_brief(acc, s["days_ahead"]),
        })
    clusters.sort(key=lambda c: (-len(c["records"]), c["account_id"]))

    mistakes = {"wrong_merge": [], "missed": []}
    for err in result["errors"]:
        a, b = by_id[err["a"]], by_id[err["b"]]
        item = _pair(a, b, resolver._evidence_info(a, b, s["pan_linking"], s["normalise"], s["guard"]))
        item["in_review"] = (err["a"], err["b"]) in waiting or (err["b"], err["a"]) in waiting
        mistakes[err["kind"]].append(item)

    account_of = {r["record_id"]: c for c in clusters for r in c["records"]}
    last = None
    if s["events"]:
        rid = f"EV{len(s['events']):03d}"
        home = account_of.get(rid)
        last = {"record_id": rid, "kind": s["events"][-1], "title": EVENTS[s["events"][-1]],
                "account_id": home["account_id"] if home and len(home["records"]) > 1 else None,
                "account_name": home["name"] if home and len(home["records"]) > 1 else None}
    return {
        "settings": s, "records": len(rows), "identity_records": result["identity_records"],
        "accounts": len(accounts), "companies_true": len({company[r["record_id"]] for r in recs if not resolver._is_signal(r)}),
        "ours": _side(result), "naive": _side(naive), "review": review[:20], "review_total": len(review),
        "mistakes": {k: v[:8] for k, v in mistakes.items()}, "clusters": clusters, "last_event": last,
    }


def benchmark(s: dict) -> dict:
    """The same settings on 15 fresh datasets. Rates are pooled over all pairs, not averaged per run."""
    runs, total, naive_total = [], {"tp": 0, "fp": 0, "fn": 0}, {"tp": 0, "fp": 0, "fn": 0}
    for seed in BENCHMARK_SEEDS:
        rows, truth = _dataset(seed, s["companies"], s["noise"], s["shared_ips"], [])
        ours = _score(rows, truth, _resolve(_records(rows, s["pin_typo"]), {}, s))
        naive = fast_evaluate(rows, truth, m1.naive_resolve(rows))
        for bucket, result in ((total, ours), (naive_total, naive)):
            for k in bucket:
                bucket[k] += result[k]
        runs.append({"seed": seed, "records": len(rows), **_side(ours)})
    rate = lambda t: {"match_rate": round(t["tp"] / max(1, t["tp"] + t["fn"]), 5),
                      "false_merge_rate": round(t["fp"] / max(1, t["tp"] + t["fp"]), 5), **t}
    return {"runs": runs, "ours": rate(total), "naive": rate(naive_total),
            "passed": sum(r["match_rate"] >= 0.95 and r["false_merge_rate"] <= 0.01 for r in runs)}
