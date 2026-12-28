"""W1 - accounts, value, missing parts and risk by city, build, stage or source channel."""
from __future__ import annotations

from collections import Counter

import claims
from ai import alerts

DIMENSIONS = ("district", "build", "stage", "source")


def _keys(store, acc: dict, by: str, gap: dict) -> list[str]:
    if by == "district":
        return [store.info[acc["account_id"]]["district"] or "Unknown district"]
    if by == "build":
        return [gap["build"] or "No build yet"]
    if by == "stage":
        return [claims.stage(acc)]
    # An account counts once in every channel it has a record from, so channels overlap.
    return sorted({r["type"] for r in acc["records"] + acc["signals"]})


def segments(store, by: str = "district") -> dict:
    if by not in DIMENSIONS:
        raise ValueError(f"by must be one of {', '.join(DIMENSIONS)}")
    with store.lock:
        cache = getattr(store, "_segments", None)
        if cache is None or cache[0] != store.revision:
            cache = store._segments = (store.revision, {})
        if by in cache[1]:
            return cache[1][by]
        at_risk = {a["account_id"] for a in alerts.current(store)}
        reviews = Counter()
        for q in store.review:
            for account in {store.account_of.get(q["a"]["record_id"]), store.account_of.get(q["b"]["record_id"])}:
                reviews[account] += 1
        rows: dict[str, dict] = {}
        for acc in store.accounts:
            aid = acc["account_id"]
            gap = claims.build_gap(acc)
            for key in _keys(store, acc, by, gap):
                row = rows.setdefault(key, {"segment": key, "accounts": 0, "records": 0, "lifetime_value_inr": 0,
                                            "pitches": 0, "review_pairs": 0, "open_alerts": 0, "_parts": Counter(),
                                            "_best": None})
                row["accounts"] += 1
                row["records"] += len(acc["records"]) + len(acc["signals"])
                row["lifetime_value_inr"] += store.info[aid]["value"]
                row["pitches"] += bool(gap["items"])
                row["review_pairs"] += reviews[aid]
                row["open_alerts"] += aid in at_risk
                row["_parts"].update(gap["items"][:3])
                if row["_best"] is None or store.info[aid]["value"] > row["_best"][0]:
                    row["_best"] = (store.info[aid]["value"], aid, acc["legal_name"])
        out = []
        for row in rows.values():
            parts, best = row.pop("_parts"), row.pop("_best")
            out.append({**row, "alert_rate": round(row["open_alerts"] / row["accounts"], 4),
                        "top_part": parts.most_common(1)[0][0] if parts else None,
                        "top_account": {"account_id": best[1], "name": best[2], "value_inr": best[0]}})
        out.sort(key=lambda r: (-r["lifetime_value_inr"], -r["accounts"], r["segment"]))
        result = {"by": by, "overlapping": by == "source", "segments": out,
                  "totals": {"accounts": len(store.accounts), "records": len(store.recs),
                             "lifetime_value_inr": sum(i["value"] for i in store.info.values()),
                             "review_pairs": len(store.review), "open_alerts": len(at_risk)}}
        cache[1][by] = result
        return result
