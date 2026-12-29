"""M4 - upload a seller's own file (CSV, Excel, Tally XML) and add its rows as records.

Two steps, so the user can check the column mapping before anything is saved:

    POST /api/v1/import/preview   file                      -> format, headers, suggested mapping, 10 sample rows
    POST /api/v1/import           file + mapping + type     -> rows added, rows skipped (with reasons)
    GET  /api/v1/imports                                    -> every import so far
"""
from __future__ import annotations

import datetime as dt
import json
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

import importers
from api.deps import get_store
from db import Store
from importers.mapping import RECORD_TYPES
from settings import get_settings

router = APIRouter()


class PreviewOut(BaseModel):
    file_name: str
    format: str
    rows_total: int
    headers: list[str]
    preset: Optional[str]
    suggested_mapping: dict
    suggested_record_type: Optional[str]
    record_types: list[str]
    sample: list[dict]


class Skipped(BaseModel):
    line: int
    reason: str


class ImportOut(BaseModel):
    import_id: str
    file_name: str
    format: str
    record_type: str
    rows_in: int
    rows_added: int
    rows_skipped: int
    skipped: list[Skipped]
    accounts_after: int


async def _read(file: UploadFile) -> tuple[str, list[str], list[dict]]:
    limit = get_settings().max_upload_mb * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(status_code=413, detail=f"File is larger than {get_settings().max_upload_mb} MB.")
    if not data.strip():
        raise HTTPException(status_code=400, detail="The file is empty.")
    try:
        fmt, headers, rows = importers.read_file(file.filename or "", data)
    except importers.ImportError_ as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if len(rows) > get_settings().max_import_rows:
        raise HTTPException(status_code=413, detail=f"More than {get_settings().max_import_rows} rows; split the file.")
    return fmt, headers, rows


def _jsonable(value):
    if isinstance(value, (dt.date, dt.datetime)):
        return value.isoformat()
    return value if value is None or isinstance(value, (str, int, float, bool)) else str(value)


@router.post("/import/preview", response_model=PreviewOut)
async def preview(file: UploadFile = File(...)):
    fmt, headers, rows = await _read(file)
    preset, mapping, record_type = importers.suggest_mapping(headers)
    return {
        "file_name": file.filename or "", "format": fmt, "rows_total": len(rows), "headers": headers,
        "preset": preset, "suggested_mapping": mapping, "suggested_record_type": record_type,
        "record_types": list(RECORD_TYPES),
        "sample": [{k: _jsonable(v) for k, v in r.items()} for r in rows[:10]],
    }


@router.post("/import", response_model=ImportOut)
async def import_file(
    file: UploadFile = File(...),
    mapping: Optional[str] = Form(None, description="JSON object {our_field: header}; empty = suggested mapping"),
    record_type: Optional[str] = Form(None, description="order, enquiry, gst, udyam, session, tender or job_post"),
    parent_filter: Optional[str] = Form(None, description="Tally only: keep one ledger group, e.g. Sundry Debtors"),
    store: Store = Depends(get_store),
):
    fmt, headers, rows = await _read(file)
    preset, suggested, suggested_type = importers.suggest_mapping(headers)
    try:
        chosen = json.loads(mapping) if mapping else suggested
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=422, detail="mapping must be a JSON object") from exc
    if not isinstance(chosen, dict):
        raise HTTPException(status_code=422, detail="mapping must be a JSON object")
    rtype = record_type or suggested_type
    if not rtype:
        raise HTTPException(status_code=422, detail=f"Choose a record_type: {', '.join(RECORD_TYPES)}")
    missing = {h for v in chosen.values() for h in ([v] if isinstance(v, str) else v) if h not in headers}
    if missing:
        raise HTTPException(status_code=422, detail=f"Columns not in the file: {', '.join(sorted(missing))}")
    try:
        records, skipped = importers.apply_mapping(
            rows, chosen, rtype, today=store.as_of - dt.timedelta(days=1), parent_filter=parent_filter)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if not records:
        raise HTTPException(status_code=422, detail={"message": "No usable rows in the file.", "skipped": skipped[:50]})
    result = store.add_records(records, file_name=file.filename or "", file_format=fmt, record_type=rtype,
                               rows_in=len(rows), rows_skipped=len(skipped))
    return {
        "import_id": result["import_id"], "file_name": file.filename or "", "format": fmt, "record_type": rtype,
        "rows_in": len(rows), "rows_added": len(records), "rows_skipped": len(skipped),
        "skipped": skipped[:50], "accounts_after": len(store.accounts),
    }


@router.get("/imports")
def list_imports(store: Store = Depends(get_store)):
    return store.imports()
