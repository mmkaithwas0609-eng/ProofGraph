"""W1 - one account as a graph: company, record, contact, product and PIN nodes.

Record-to-record edges are the evidence that joined them, labelled with the strongest
clue and its points. Only the strongest path through the records is returned (a maximum
spanning tree): it is what holds the account together, and it stays readable.
"""
from __future__ import annotations

import resolver
from ai import alerts
from ai.explain import CLUE_LABEL, mask
from db import person_key, person_of


def _joins(recs: list[dict], labels: dict) -> list[dict]:
    pairs = []
    for i, a in enumerate(recs):
        for b in recs[i + 1:]:
            info = resolver._evidence_info(a, b)
            label = resolver._label_between(labels, a["record_id"], b["record_id"])
            if label == "different" or (info["blocked"] and label != "same"):
                continue
            pairs.append((1.0 if label == "same" else info["probability"], info["score"], a["record_id"], b["record_id"], info, label))
    pairs.sort(key=lambda p: (-p[0], -p[1], p[2], p[3]))
    parent = {r["record_id"]: r["record_id"] for r in recs}

    def find(x):
        while parent[x] != x:
            x = parent[x]
        return x

    out = []
    for p, score, a, b, info, label in pairs:
        ra, rb = find(a), find(b)
        if ra == rb:
            continue
        parent[ra] = rb
        helping = sorted((c for c in info["parts"] if c["weight"] > 0), key=lambda c: -c["weight"])
        out.append({
            "from": a, "to": b, "kind": "match", "p": round(info["probability"], 4), "points": info["points"],
            "z": round(score - 6.0, 3),
            "label": "Confirmed by a rep" if label == "same" else CLUE_LABEL[helping[0]["clue"]] if helping else "Weak link",
            "clues": [{"label": CLUE_LABEL[c["clue"]], "weight": c["weight"], "points": c["points"]} for c in info["parts"]],
        })
    return out


def build(store, account_id: str) -> dict | None:
    with store.lock:
        acc = store.by_id.get(account_id)
        if acc is None:
            return None
        info = store.info[account_id]
        company = f"company:{account_id}"
        nodes = [{"id": company, "kind": "company", "label": acc["legal_name"], "state": info["identity_state"],
                  "confidence": info["confidence"], "district": info["district"]}]
        edges, seen = [], {company}

        def node(key: str, kind: str, label: str, **extra) -> str:
            if key not in seen:
                seen.add(key)
                nodes.append({"id": key, "kind": kind, "label": label, **extra})
            return key

        for r in acc["records"] + acc["signals"]:
            rid, signal = r["record_id"], resolver._is_signal(r)
            node(rid, "record", r["name"] or r["type"], type=r["type"], days_ago=r["days_ago"], signal=signal,
                 gstin=r["gstin"], record_id=rid)
            edges.append({"from": rid, "to": company, "kind": "signal" if signal else "member",
                          "label": "Supporting signal" if signal else "Belongs to"})
            person = person_of(r["email"])
            if person:
                edges.append({"from": rid, "to": node(f"contact:{person_key(r['email'])}", "contact", mask(r["email"])),
                              "kind": "contact", "label": "Contact on this record"})
            for item in r["items"]:
                edges.append({"from": rid, "to": node(f"product:{item}", "product", item), "kind": "product",
                              "label": "Bought" if r["type"] == "order" else "Browsed"})
            if r["pin"]:
                edges.append({"from": rid, "to": node(f"pin:{r['pin']}", "pin", r["pin"], district=r["district"]),
                              "kind": "pin", "label": "PIN on this record"})
        edges += _joins(acc["records"], store.labels)
        return {"account_id": account_id, "name": acc["legal_name"], "nodes": nodes, "edges": edges,
                "counts": {"records": len(acc["records"]), "signals": len(acc["signals"]),
                           "joins": max(0, len(acc["records"]) - 1)}}


def network(store) -> dict:
    """Every account at once, for the 3D network: its records by type, and the pairs waiting for a person."""
    with store.lock:
        cached = getattr(store, "_network", None)
        if cached and cached[0] == store.revision:
            return cached[1]
        flagged = {a["account_id"] for a in alerts.current(store)}
        accounts = [{
            "account_id": acc["account_id"], "name": acc["legal_name"],
            "district": store.info[acc["account_id"]]["district"] or "Unknown district",
            "value_inr": store.info[acc["account_id"]]["value"], "alert": acc["account_id"] in flagged,
            "types": [r["type"] for r in acc["records"] + acc["signals"]],
        } for acc in store.accounts]
        links: dict[tuple[str, str], float] = {}
        for q in store.review:
            pair = tuple(sorted((store.account_of[q["a"]["record_id"]], store.account_of[q["b"]["record_id"]])))
            links[pair] = max(links.get(pair, 0.0), q["probability"])
        out = {"accounts": accounts, "records": len(store.recs),
               "links": [{"from": a, "to": b, "p": p} for (a, b), p in sorted(links.items())]}
        store._network = (store.revision, out)
        return out
