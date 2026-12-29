"""M4 - search, account brief, territory and leads (build plan sections 6 and 7.3)."""
from __future__ import annotations

import re
import time

from rapidfuzz import fuzz

import claims
from common import normalise_name
from db import Store, pin_area, round_floats

FACT_ORDER = ["GSTIN", "PAN", "PIN/district", "Registered for", "Bought", "Browsing now", "Tender", "Hiring",
              "Contact person", "Phone", "Email"]
INDUSTRY_WORDS = ["robotics", "automation", "aerospace", "electronics", "manufacturing", "engineering", "uav"]


def _digits(text: str) -> str:
    return re.sub(r"\D", "", text or "")


def _members(acc: dict) -> list[dict]:
    return acc["records"] + acc["signals"]


# ------------------------------------------------------------------ search

def _match(acc: dict, q: str) -> tuple[str, int] | None:
    """(matched_on, rank) for one account, or None. Lower rank = better match."""
    raw = q.strip()
    low = raw.lower()
    digits = _digits(raw)
    recs = _members(acc)
    if re.fullmatch(r"\d{6}", raw):
        return ("pin", 0) if any(r["pin"] == raw for r in recs) else None
    compact = re.sub(r"\s", "", raw).upper()
    if re.fullmatch(r"\d{2}[A-Z][A-Z0-9]{0,12}", compact) and any(r["gstin"].startswith(compact) for r in recs):
        return "gstin", 0
    if re.fullmatch(r"[+\d\s-]{6,}", raw) and len(digits) >= 6 and any(digits[-10:] in _digits(r["phone"]) for r in recs if r["phone"]):
        return "phone", 0
    if "." in low or "@" in low:
        wanted = low.split("@")[-1]
        if any(r["email"] and wanted in r["email"].split("@")[-1] for r in recs):
            return "email_domain", 0
    wanted = normalise_name(raw)
    if len(wanted) < 2:
        return None
    names = {normalise_name(acc["legal_name"])} | {normalise_name(r["name"]) for r in acc["records"] if r["name"]}
    if any(wanted in n for n in names):
        return "name", 1
    # typo-tolerant: every word typed must closely match some word of the name
    words = [w for w in wanted.split() if len(w) >= 3]
    if words and any(all(any(fuzz.ratio(w, x) >= 80 for x in n.split()) for w in words) for n in names):
        return "name", 2
    return None


def search(store: Store, q: str) -> dict:
    start = time.perf_counter()
    hits = []
    with store.lock:
        for acc in store.accounts:
            found = _match(acc, q or "")
            if found:
                info = store.info[acc["account_id"]]
                hits.append((found[1], -len(_members(acc)), acc["account_id"], {
                    "account_id": acc["account_id"], "name": acc["legal_name"], "matched_on": found[0],
                    "district": info["district"], "identity_state": info["identity_state"],
                    "records": len(_members(acc)),
                }))
    hits.sort(key=lambda h: h[:3])
    return {"query": q, "took_ms": round((time.perf_counter() - start) * 1000), "results": [h[3] for h in hits[:6]]}


# ------------------------------------------------------------------ brief

def _shift(acc: dict, days: int) -> dict:
    """A copy of the account seen `days` into the future (only ages change)."""
    if not days:
        return acc
    move = lambda r: {**r, "days_ago": r["days_ago"] + days}
    return {**acc, "records": [move(r) for r in acc["records"]], "signals": [move(r) for r in acc["signals"]]}


def _extra_claims(acc: dict) -> list[dict]:
    """Facts the brief needs beyond M2's identity claims: purchases, browsing, tenders, hiring."""
    out = []
    orders = [r for r in acc["records"] if r["type"] == "order"]
    if orders:
        items = sorted({i for r in orders for i in r["items"]})
        out.append(claims._claim("Bought", ", ".join(items), False, orders))
    sessions = [r for r in _members(acc) if r["type"] == "session" and r["items"]]
    if sessions:
        recent = sorted(sessions, key=lambda r: r["days_ago"])[:3]
        out.append(claims._claim("Browsing now", ", ".join(sorted({i for r in recent for i in r["items"]})), False, recent))
    by_activity: dict[str, list[dict]] = {}
    for r in acc["records"]:
        if r["type"] == "udyam" and r.get("detail"):
            by_activity.setdefault(r["detail"], []).append(r)
    for detail, sources in sorted(by_activity.items()):
        out.append(claims._claim("Registered for", detail, False, sources))
    tenders = [r for r in acc["signals"] if r["type"] == "tender"]
    detailed = [r for r in tenders if r.get("detail") and "bid GEM/" in r["detail"]]
    if detailed:   # real GeM bids are worth naming one by one, newest first
        for r in sorted(detailed, key=lambda r: (r["days_ago"], r["record_id"])):
            out.append(claims._claim("Tender", r["detail"], False, [r]))
    elif tenders:
        out.append(claims._claim("Tender", f"Public tender ({len({r['origin_id'] for r in tenders})} notice, "
                                 f"{len(tenders)} listing{'s' if len(tenders) > 1 else ''})", False, tenders))
    jobs = [r for r in acc["signals"] if r["type"] == "job"]
    if jobs:
        out.append(claims._claim("Hiring", f"{len(jobs)} job post{'s' if len(jobs) > 1 else ''}", False, jobs))
    return out


def _api_claim(c: dict) -> dict:
    return round_floats({**c, "origins": len(c["origins"]) if isinstance(c["origins"], list) else c["origins"]})


def account_brief(store: Store, account_id: str, days_ahead: int = 0) -> dict | None:
    with store.lock:
        acc = store.by_id.get(account_id)
        if acc is None:
            return None
        info = store.info[account_id]
        view = _shift(acc, max(0, days_ahead))
        all_claims = claims.build_claims(view) + _extra_claims(view)
        all_claims.sort(key=lambda c: (FACT_ORDER.index(c["fact"]) if c["fact"] in FACT_ORDER else 99, c["value"]))
        gap = claims.build_gap(view)
        merged = {}
        for r in _members(acc):
            merged[r["type"]] = merged.get(r["type"], 0) + 1
        last = info["last_order_days"]
        return {
            "account_id": account_id,
            "legal_name": acc["legal_name"],
            "identity": {"state": info["identity_state"], "confidence": info["confidence"], "merged": merged},
            "stage": claims.stage(view),
            "lifetime_value_inr": info["value"],
            "last_order_days": None if last is None else last + max(0, days_ahead),
            "pitch": {"items": gap["items"][:3], "build": gap["build"], "reason": gap["reason"], "timing": gap["timing"]},
            "claims": [_api_claim(c) for c in all_claims],
        }


# ------------------------------------------------------------------ territory

def _territory_score(info: dict) -> float:
    if info["last_order_days"] is None:
        return 0.0
    return round(info["value"] * 0.5 ** (info["last_order_days"] / 60), 1)


def territory(store: Store, pin: str | None = None, district: str | None = None, build: str | None = None) -> dict:
    pin = _digits(pin or "")[:6] or None
    with store.lock:
        area = pin_area(pin, store.recs) if pin else (district or "").strip() or None
        rows = []
        for acc in store.accounts:
            info = store.info[acc["account_id"]]
            at_pin = bool(pin) and any(r["pin"] == pin for r in _members(acc))
            in_area = bool(area) and (info["district"] or "").lower() == area.lower()
            if (pin or area) and not (at_pin or in_area):
                continue
            gap = claims.build_gap(acc)
            if build and gap["build"] != build:
                continue
            rows.append({
                "account_id": acc["account_id"], "name": acc["legal_name"], "score": _territory_score(info),
                "lifetime_value_inr": info["value"], "last_order_days": info["last_order_days"],
                "stage": claims.stage(acc), "top_gap": gap["items"][0] if gap["items"] else None,
                "_pin_first": 0 if at_pin else 1,
            })
        rows.sort(key=lambda r: (r["_pin_first"], -r["score"], -r["lifetime_value_inr"], r["account_id"]))
        for r in rows:
            r.pop("_pin_first")
        return {"filter": {"pin": pin, "district": area, "build": build or None}, "accounts": rows}


# ------------------------------------------------------------------ leads

def _industry(name: str) -> str | None:
    words = normalise_name(name).split()
    for word in INDUSTRY_WORDS:
        if word in words:
            return "UAV Systems" if word == "uav" else word.capitalize()
    return None


def _activity_fit(detail: str) -> tuple[float, str]:
    """How close a registered activity (NIC code) is to buying drone parts."""
    for prefix, points in (("NIC 3030", 2.0), ("NIC 2651", 1.0), ("NIC 2610", 1.0), ("NIC 2710", 1.0), ("NIC 2720", 1.0)):
        if prefix in detail:
            return points, f"Registered for: {detail.split(' (NIC')[0].lower()}"
    return 0.0, ""


def leads(store: Store) -> list[dict]:
    with store.lock:
        customers = [(store.info[a["account_id"]]["district"], _industry(a["legal_name"]))
                     for a in store.accounts if not store.info[a["account_id"]]["is_lead"]]
        out = []
        for acc in store.accounts:
            info = store.info[acc["account_id"]]
            if not info["is_lead"]:
                continue
            industry, district = _industry(acc["legal_name"]), info["district"]
            near = sum(1 for d, i in customers if i and i == industry and d == district)
            far = sum(1 for d, i in customers if i and i == industry and d != district)
            score, evidence = 2.0 * near + 0.5 * far, []
            if industry and (near or far):
                where = f", {near} in {district}" if near else ""
                evidence.append(f"{industry}, like {near + far} paying customer{'s' if near + far > 1 else ''}{where}")
            elif industry:
                evidence.append(f"{industry}: no paying customer in this industry yet")
            tenders = [r for r in acc["signals"] if r["type"] == "tender" and r["days_ago"] <= 60]
            if tenders:
                score += 3 + (0.1 * min(len(tenders), 20) if store.is_real else 0)
                newest = min(r["days_ago"] for r in tenders)
                evidence.append(f"{len(tenders)} drone bids on GeM, newest {newest} day{'' if newest == 1 else 's'} ago" if store.is_real and len(tenders) > 1
                                else f"Public tender {newest} days ago")
            jobs = [r for r in acc["signals"] if r["type"] == "job" and r["days_ago"] <= 90]
            if jobs:
                score += 2
                evidence.append("Hiring in the last 90 days")
            for r in acc["records"]:
                points, words = _activity_fit(r.get("detail") or "")
                if points:
                    score += points
                    evidence.append(words)
                    break
            if any(r["type"] == "udyam" for r in acc["records"]):
                evidence.append("Udyam-registered MSME")
            out.append({"account_id": acc["account_id"], "name": acc["legal_name"], "district": district,
                        "score": score, "evidence": evidence})
        out.sort(key=lambda l: (-l["score"], l["name"]))
        return out[:20]
