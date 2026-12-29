"""What a rep needs next: hybrid search, priority list (checked first) and the merge trace."""
import csv
import io
import re

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter

import rep
from api.deps import get_store
from db import Store

router = APIRouter()


@router.get("/find")
def find(q: str = Query("", max_length=100), limit: int = Query(8, ge=1, le=30), store: Store = Depends(get_store)):
    """Hybrid search: keyword (BM25 + exact identifiers) + semantic (names) + vector (character 3-grams)."""
    return rep.find(store, q, limit)


@router.get("/priority")
def priority(limit: int = Query(30, ge=1, le=100), store: Store = Depends(get_store)):
    """Who to approach first; the top 20 have their merges checked first."""
    return rep.priority(store, limit)


@router.get("/account/{account_id}/merge")
def merge(account_id: str, store: Store = Depends(get_store)):
    """Which rows were merged into this customer, in joining order, with the clues that joined each one."""
    out = rep.merge_trace(store, account_id)
    if out is None:
        raise HTTPException(status_code=404, detail="No such account")
    return out


def _analysis(store: Store, import_id: str) -> dict:
    data = rep.upload_analysis(store, import_id)
    if data is None:
        raise HTTPException(status_code=404, detail="No such upload")
    return data


def _download_name(data: dict, ext: str) -> str:
    stem = re.sub(r"[^A-Za-z0-9_-]+", "_", (data["file_name"] or "upload").rsplit(".", 1)[0]).strip("_") or "upload"
    return f"proofgraph_{data['import_id']}_{stem}.{ext}"


@router.get("/imports/{import_id}/analysis")
def upload_analysis(import_id: str, store: Store = Depends(get_store)):
    """Every uploaded row: the customer it joined and why, that customer's priority, and the merge check."""
    return _analysis(store, import_id)


@router.get("/imports/{import_id}/analysis.csv")
def upload_analysis_csv(import_id: str, store: Store = Depends(get_store)):
    data = _analysis(store, import_id)
    head, body = rep.analysis_table(data)
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(head)
    writer.writerows(body)
    # utf-8 with a BOM so Excel shows ₹ and Indian names correctly
    return Response(content="\ufeff" + out.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{_download_name(data, "csv")}"'})


@router.get("/imports/{import_id}/analysis.xlsx")
def upload_analysis_xlsx(import_id: str, store: Store = Depends(get_store)):
    data = _analysis(store, import_id)
    head, body = rep.analysis_table(data)
    wb = Workbook()
    ws = wb.active
    ws.title = "Rows"
    ws.append(head)
    for row in body:
        ws.append(row)
    for cell in ws[1]:
        cell.font = Font(bold=True)
    ws.freeze_panes = "A2"
    for i, title in enumerate(head, start=1):
        width = max([len(str(title))] + [len(str(r[i - 1])) for r in body[:200]])
        ws.column_dimensions[get_column_letter(i)].width = min(max(10, width + 2), 60)
    cs = wb.create_sheet("Customers")
    cs.append(["Priority rank", "Customer", "Customer id", "Priority (0-100)", "Stage", "Why this priority",
               "Rows from this file", "Merge check", "Checked in priority order"])
    for cell in cs[1]:
        cell.font = Font(bold=True)
    for c in data["customers"]:
        cs.append([c["rank"], c["name"], c["account_id"], c["priority"], c["stage"], "; ".join(c["why"]),
                   c["rows_from_file"], c["merge"]["label"], c["merge"]["order"]])
    cs.freeze_panes = "A2"
    for col, width in zip("ABCDEFGHI", (12, 40, 12, 14, 14, 50, 16, 26, 22)):
        cs.column_dimensions[col].width = width
    buf = io.BytesIO()
    wb.save(buf)
    return Response(content=buf.getvalue(),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{_download_name(data, "xlsx")}"'})
