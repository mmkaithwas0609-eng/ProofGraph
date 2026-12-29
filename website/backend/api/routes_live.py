"""W1 - the Live Upload page: import a file and report what happened to every row.

The import itself is M4's POST /import (same cleaning, same skip reasons). This adds the
before and after counts, where each row went, and the alerts the file raised.
"""
from __future__ import annotations

from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

import generator
from ai import alerts
from ai.explain import mask
from api import routes_import
from api.deps import get_store
from common import normalise_name
from db import Store, load_dataset

router = APIRouter()
SAMPLES = Path(__file__).resolve().parents[1] / "eval" / "samples"
SAMPLE_INFO = {
    "live_demo_orders.csv": ("Orders that raise alerts", "6 rows: 2 match, 2 are a new customer, 2 look like false merges", "order"),
    "tally_sales_register.csv": ("Tally sales register", "100 orders, as exported from Tally", "order"),
    "indiamart_leads.csv": ("IndiaMART leads", "100 enquiries", "enquiry"),
    "customers.xlsx": ("Customer master", "100 GST records in Excel", "gst"),
}
SHOWN_ROWS = 60


@router.get("/upload/samples")
def samples():
    return [{"file": name, "title": title, "note": note, "record_type": rtype}
            for name, (title, note, rtype) in SAMPLE_INFO.items() if (SAMPLES / name).exists()]


@router.get("/upload/samples/{name}")
def sample(name: str):
    if name not in SAMPLE_INFO or not (SAMPLES / name).exists():
        raise HTTPException(status_code=404, detail="No such sample file")
    return FileResponse(SAMPLES / name, filename=name)


def _counts(store: Store) -> dict:
    return {"records": len(store.rows), "accounts": len(store.accounts), "alerts": len(alerts.current(store)),
            "review": len(store.review)}


@router.post("/upload/live")
async def upload_live(file: UploadFile = File(...), mapping: Optional[str] = Form(None),
                      record_type: Optional[str] = Form(None), store: Store = Depends(get_store)):
    before = _counts(store)
    old_ids = set(store.rec_by_id)
    old_alerts = {a["id"] for a in alerts.current(store)}
    result = await routes_import.import_file(file=file, mapping=mapping, record_type=record_type,
                                             parent_filter=None, store=store)
    with store.lock:
        new = [r for r in store.recs if r["record_id"] not in old_ids]
        raw = {r["record_id"]: r for r in store.rows}
        found = alerts.current(store)
        flagged = {r["record_id"] for a in found if a["id"] not in old_alerts for g in a["groups"] for r in g}
        rows, matched, fresh = [], 0, set()
        for r in new:
            account = store.by_id.get(store.account_of.get(r["record_id"]))
            members = (account["records"] + account["signals"]) if account else []
            joined = any(m["record_id"] in old_ids for m in members)
            matched += joined
            if account and not joined:
                fresh.add(account["account_id"])
            if len(rows) < SHOWN_ROWS:
                rows.append({
                    "record_id": r["record_id"], "name": r["name"], "clean_name": normalise_name(r["name"]),
                    "gstin": r["gstin"], "phone": mask(r["phone"]) if r["phone"] else "", "pin": r["pin"],
                    "product": raw[r["record_id"]].get("product") or "",
                    "account_id": account["account_id"] if account else None,
                    "account_name": account["legal_name"] if account else None,
                    "outcome": "alert" if r["record_id"] in flagged else "matched" if joined else "new",
                })
        return {**result, "before": before, "after": _counts(store), "rows_matched": matched,
                "accounts_created": len(fresh), "rows": rows, "rows_hidden": max(0, len(new) - len(rows)),
                "alerts_raised": [a for a in found if a["id"] not in old_alerts]}


@router.post("/dataset/demo600")
def reload_demo(store: Store = Depends(get_store)):
    """Put the starting data back (demo600, or the real records). Uploads, labels and receipts are removed."""
    if store.is_real:
        store.reset_real()
        return _counts(store)
    preset = generator.dataset_config("demo600")
    with store.lock:
        records, truth = generator.make_named_dataset("demo600")
        load_dataset(store.con, records, truth, {k: preset[k] for k in ("seed", "records", "noise")})
        store.rebuild()
        return _counts(store)
