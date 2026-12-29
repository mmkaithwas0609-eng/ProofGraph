"""W1 (shared with the app team) - suspected false merges.

After every rebuild, upload or label each account is checked again. One check does
all the work: take the links that hold an account together, drop the doubtful ones,
and see whether the account falls apart. If it does, the pieces are probably
different companies, and one alert is raised for the account.

| trigger         | a link is doubtful when                                                   | severity |
| --------------- | ------------------------------------------------------------------------- | -------- |
| rep_label       | a rep said "different", yet both records are still in one account          | High     |
| different_names | the two names have similarity below 0.60                                   | High     |
| weak_link       | without the shared phone it scores under 0.90, and the mail domains differ | High     |
| upload_join     | it runs through an uploaded row that ties two older accounts together      | Medium*  |
| legal_form      | two Udyam registrations share a name, but one is an LLP and one a Limited | Medium   |
| model_disagrees | the learned model gives it p < 0.50 while the rules give p >= 0.90         | Medium   |

* High when the two names are also under 0.60 similar.

They are tried in this order: rep_label, upload_join, different_names, weak_link,
legal_form, model_disagrees. The first one that fires is reported, so one problem raises one alert.

Resolving an alert:
  split  labels every link between the pieces "different"; the account comes apart
  keep   labels the same links "same"; the account stays and the alert is closed
Both are ordinary rep labels, so they survive a restart and train the learned model.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json

from rapidfuzz.distance import JaroWinkler

import resolver
from ai import learned
from common import normalise_name

NAME_FLOOR = 0.60
MERGE_P, MERGE_POINTS = 0.90, 2
MODEL_DOUBT = 0.50
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
SEVERITY = {"rep_label": "High", "different_names": "High", "weak_link": "High",
            "upload_join": "Medium", "legal_form": "Medium", "model_disagrees": "Medium"}
TITLES = {
    "rep_label": "Labelled different, still joined",
    "different_names": "Two very different names in one account",
    "weak_link": "Only a shared phone holds this account together",
    "upload_join": "An uploaded row joined two accounts",
    "legal_form": "Same name, two kinds of company",
    "model_disagrees": "The learned model doubts this merge",
}


# ------------------------------------------------------------------ helpers

def _qualifies(info: dict) -> bool:
    return not info["blocked"] and info["probability"] >= MERGE_P and info["points"] >= MERGE_POINTS


def _name_similarity(a: dict, b: dict) -> float | None:
    na, nb = normalise_name(a["name"]), normalise_name(b["name"])
    return JaroWinkler.similarity(na, nb) if na and nb else None


def _company_domain(record: dict) -> str:
    domain = resolver._domain(record)
    return domain if resolver._is_company_domain(domain) else ""


def _legal_form(record: dict) -> str:
    """An LLP and a private limited company are always separate legal entities, even with one name."""
    words = record["name"].lower().replace(".", " ").split()
    return "LLP" if "llp" in words else "Limited" if {"limited", "ltd"} & set(words) else ""


def _imported(record: dict) -> bool:
    return str(record["record_id"]).startswith("IMP")


def _pieces(ids: list[str], links: list[tuple[str, str]]) -> list[list[str]]:
    """Connected groups of ids, largest first."""
    parent = {i: i for i in ids}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for a, b in links:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[max(ra, rb)] = min(ra, rb)
    groups: dict[str, list[str]] = {}
    for i in ids:
        groups.setdefault(find(i), []).append(i)
    return sorted(groups.values(), key=lambda g: (-len(g), g[0]))


def _account_links(acc: dict, labels: dict) -> dict[tuple[str, str], dict]:
    """Every pair inside an account that is a merge link on its own, or that a rep labelled."""
    recs, links = acc["records"], {}
    for i, a in enumerate(recs):
        for b in recs[i + 1:]:
            info = resolver._evidence_info(a, b)
            label = resolver._label_between(labels, a["record_id"], b["record_id"])
            if label or _qualifies(info):
                links[(a["record_id"], b["record_id"])] = {"a": a, "b": b, "info": info, "label": label}
    return links


# ------------------------------------------------------------------ the five triggers

def _doubt(trigger: str, link: dict, model: dict | None) -> bool:
    a, b, info = link["a"], link["b"], link["info"]
    if link["label"] == "different":
        return True            # never holds an account together, whatever the trigger
    if link["label"] == "same":
        return False           # a person has already confirmed this link
    if trigger == "different_names":
        similarity = _name_similarity(a, b)
        return similarity is not None and similarity < NAME_FLOOR
    if trigger == "weak_link":
        da, db = _company_domain(a), _company_domain(b)
        if not (da and db and da != db):
            return False
        rest = [p for p in info["parts"] if p["clue"] not in ("phone", "ip")]
        return (len(rest) < len(info["parts"])
                and (resolver._prob(sum(p["weight"] for p in rest)) < MERGE_P
                     or sum(p["points"] for p in rest) < MERGE_POINTS))
    if trigger == "legal_form":
        forms = {_legal_form(a), _legal_form(b)}
        return a["type"] == b["type"] == "udyam" and forms == {"LLP", "Limited"}
    if trigger == "model_disagrees":
        return model is not None and learned.score(model, info)[1] < MODEL_DOUBT
    return False


def _find(acc: dict, labels: dict, model: dict | None) -> dict | None:
    """The first trigger that pulls this account apart: {trigger, groups, link}, or None."""
    if len(acc["records"]) < 2:
        return None
    links = _account_links(acc, labels)
    ids = [r["record_id"] for r in acc["records"]]
    by_id = {r["record_id"]: r for r in acc["records"]}

    # A "different" label whose two records still share the account.
    said_no = [k for k, l in links.items() if l["label"] == "different"]
    if said_no:
        a, b = said_no[0]
        groups = [[a], [b]]
        for rid in ids:        # each other record goes with whichever side it matches better
            if rid in (a, b):
                continue
            pa = resolver._evidence_info(by_id[rid], by_id[a])["probability"]
            pb = resolver._evidence_info(by_id[rid], by_id[b])["probability"]
            groups[0 if pa >= pb else 1].append(rid)
        return {"trigger": "rep_label", "groups": groups, "link": links[(a, b)]}

    found = _uploaded_bridge(ids, by_id, links)
    if found:
        return found
    for trigger in ("different_names", "weak_link", "legal_form", "model_disagrees"):
        found = _split_by(trigger, ids, links, model)
        if found:
            return found
    return None


def _uploaded_bridge(ids: list[str], by_id: dict, links: dict) -> dict | None:
    """Without the uploaded rows, would the older records still be one account?"""
    old = [i for i in ids if not _imported(by_id[i])]
    if not old or len(old) == len(ids):
        return None
    groups = _pieces(old, [k for k in links if k[0] in old and k[1] in old and links[k]["label"] != "different"])
    if len(groups) < 2:
        return None
    for rid in ids:            # an uploaded row sides with the piece it matches best
        if _imported(by_id[rid]):
            best = max(groups, key=lambda g: max(
                resolver._evidence_info(by_id[rid], by_id[o])["score"] for o in g if not _imported(by_id[o])))
            best.append(rid)
    side = {i: n for n, g in enumerate(groups) for i in g}
    crossing = {k: l for k, l in links.items() if side[k[0]] != side[k[1]]}
    if not crossing or any(l["label"] == "same" for l in crossing.values()):
        return None
    key = min(crossing, key=lambda k: (crossing[k]["info"]["probability"], k))
    return {"trigger": "upload_join", "groups": groups, "link": crossing[key]}


def _split_by(trigger: str, ids: list[str], links: dict, model: dict | None) -> dict | None:
    doubtful = {k: l for k, l in links.items() if _doubt(trigger, l, model)}
    if not doubtful:
        return None
    groups = _pieces(ids, [k for k in links if k not in doubtful])
    if len(groups) < 2:
        return None
    side = {i: n for n, g in enumerate(groups) for i in g}
    crossing = {k: l for k, l in doubtful.items() if side[k[0]] != side[k[1]]}
    if not crossing:
        return None
    key = min(crossing, key=lambda k: (crossing[k]["info"]["probability"], k))
    return {"trigger": trigger, "groups": groups, "link": crossing[key]}


# ------------------------------------------------------------------ alert objects

def _reason(found: dict, model: dict | None) -> str:
    a, b, info = found["link"]["a"], found["link"]["b"], found["link"]["info"]
    names = f"“{a['name'] or a['record_id']}” and “{b['name'] or b['record_id']}”"
    trigger = found["trigger"]
    if trigger == "rep_label":
        return f"A rep said {names} are different companies, but other records still hold them in one account."
    if trigger == "different_names":
        clues = ", ".join(p["text"].split(" (")[0] for p in info["parts"] if p["weight"] > 0)
        return (f"{names} are joined by {clues}, but the names are only "
                f"{_name_similarity(a, b):.0%} alike. The number may have moved to a new owner.")
    if trigger == "weak_link":
        rest = resolver._prob(sum(p["weight"] for p in info["parts"] if p["clue"] not in ("phone", "ip")))
        return (f"{names} share one phone but use different mail domains ({_company_domain(a)} and "
                f"{_company_domain(b)}). Without the phone this link scores {rest:.2f}, not {info['probability']:.2f}. "
                "They may be sister companies.")
    if trigger == "legal_form":
        return (f"{names} match on name and area, but an LLP and a limited company are separate legal entities. "
                "It may be one business that converted, or two related ones. The register alone cannot say.")
    if trigger == "upload_join":
        row = a if _imported(a) else b
        return (f"Uploaded row {row['record_id']} matches records that used to be in {len(found['groups'])} "
                f"separate accounts, so it joined them. Check {names}.")
    return (f"The rules are {info['probability']:.0%} sure {names} are one company. "
            f"The learned weights say {learned.score(model, info)[1]:.0%}.")


def _alert(store, acc: dict, found: dict, model: dict | None) -> dict:
    a, b = found["link"]["a"], found["link"]["b"]
    severity = SEVERITY[found["trigger"]]
    if found["trigger"] == "upload_join" and (_name_similarity(a, b) or 1.0) < NAME_FLOOR:
        severity = "High"
    pair = sorted((a["record_id"], b["record_id"]))
    # The id follows the pieces, not the account number: account numbers move when data changes.
    pieces = sorted("+".join(sorted(g)) for g in found["groups"])
    key = "|".join([found["trigger"], *pieces])
    records = store.rec_by_id
    return {
        "id": "AL-" + hashlib.sha256(key.encode()).hexdigest()[:10].upper(),
        "account_id": acc["account_id"],
        "account_name": acc["legal_name"],
        "record_ids": pair,
        "trigger": found["trigger"],
        "title": TITLES[found["trigger"]],
        "reason": _reason(found, model),
        "probability": round(found["link"]["info"]["probability"], 4),
        "severity": severity,
        "suggested_action": "split" if severity == "High" or found["trigger"] == "legal_form" else "keep",
        "groups": [[{"record_id": i, "type": records[i]["type"], "name": records[i]["name"]} for i in g]
                   for g in found["groups"]],
        "district": store.info[acc["account_id"]]["district"],
        "value_at_risk_inr": store.info[acc["account_id"]]["value"],
    }


def current(store) -> list[dict]:
    """Open alerts, newest first. Worked out once per change to the data."""
    with store.lock:
        cached = getattr(store, "_alerts", None)
        if cached is not None and cached[0] == store.revision:
            return cached[1]
        model = learned.model(store)
        found = []
        for acc in store.accounts:
            hit = _find(acc, store.labels, model)
            if hit:
                found.append(_alert(store, acc, hit, model))
        _save_new(store, found)
        found.sort(key=lambda x: x["id"])
        found.sort(key=lambda x: (x["created_at"], x["severity"] == "High"), reverse=True)
        store._alerts = (store.revision, found)
        return found


def _save_new(store, found: list[dict]) -> None:
    """Remember when each alert first fired, so its time does not change on the next rebuild."""
    known = {r["id"]: r["created_at"] for r in store.con.execute("SELECT id, created_at FROM alerts")}
    now = dt.datetime.now(IST).isoformat(timespec="seconds")
    with store.con:
        for alert in found:
            alert["created_at"] = known.get(alert["id"], now)
            if alert["id"] in known:   # it was resolved earlier and later data brought it back
                store.con.execute("UPDATE alerts SET status = 'open' WHERE id = ? AND status <> 'open'", (alert["id"],))
                continue
            store.con.execute(
                "INSERT INTO alerts (id, trigger_name, severity, title, reason, record_ids, probability, created_at, status)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')",
                (alert["id"], alert["trigger"], alert["severity"], alert["title"], alert["reason"],
                 json.dumps(alert["record_ids"]), alert["probability"], now))
        # Open alerts that no longer apply were cured by new data or a label elsewhere.
        live = {a["id"] for a in found}
        for row in list(store.con.execute("SELECT id FROM alerts WHERE status = 'open'")):
            if row["id"] not in live:
                store.con.execute("UPDATE alerts SET status = 'cleared', resolved_at = ? WHERE id = ?", (now, row["id"]))


def history(store, limit: int = 20) -> list[dict]:
    """Alerts a person resolved, newest first."""
    rows = store.con.execute(
        "SELECT id, trigger_name, severity, title, reason, record_ids, action, resolved_by, resolved_at FROM alerts"
        " WHERE status = 'resolved' ORDER BY resolved_at DESC, id LIMIT ?", (limit,))
    return [{**dict(r), "record_ids": json.loads(r["record_ids"])} for r in rows]


def resolve(store, alert_id: str, action: str, by: str = "") -> dict | None:
    """Split or keep. Returns what changed, or None when no such alert is open."""
    if action not in ("split", "keep"):
        raise ValueError("action must be split or keep")
    with store.lock:
        alert = next((a for a in current(store) if a["id"] == alert_id), None)
        if alert is None:
            return None
        before = store.metrics["proofgraph"]
        accounts_before = len(store.accounts)
        answer = "same" if action == "keep" else "different"
        groups = [[r["record_id"] for r in g] for g in alert["groups"]]
        pairs = []
        for n, group in enumerate(groups):
            for a, b in ((a, b) for other in groups[n + 1:] for a in group for b in other):
                if _qualifies(resolver._evidence_info(store.rec_by_id[a], store.rec_by_id[b])):
                    pairs.append((tuple(sorted((a, b))), answer))
        pairs = pairs or [(tuple(alert["record_ids"]), answer)]
        store.add_labels(pairs)
        now = dt.datetime.now(IST).isoformat(timespec="seconds")
        with store.con:
            store.con.execute("UPDATE alerts SET status = 'resolved', action = ?, resolved_by = ?, resolved_at = ? WHERE id = ?",
                              (action, by, now, alert_id))
        after = store.metrics["proofgraph"]
        still_open = current(store)
        return {
            "ok": True, "id": alert_id, "action": action, "labels_added": len(pairs),
            "accounts_before": accounts_before, "accounts_after": len(store.accounts),
            "account_ids": sorted({store.account_of[r["record_id"]] for g in alert["groups"] for r in g}),
            "false_merge_rate_before": before["false_merge_rate"], "false_merge_rate_after": after["false_merge_rate"],
            "open_alerts": len(still_open),
        }
