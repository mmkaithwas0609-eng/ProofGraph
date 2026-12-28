"""M4 - read CSV, Excel and Tally XML files into (headers, rows)."""
from __future__ import annotations

import csv
import io
from pathlib import PurePath


class ImportError_(ValueError):
    """A file we cannot read. The message is safe to show to the user."""


def _decode(data: bytes) -> str:
    for encoding in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise ImportError_("Could not read the file's text encoding.")


def _clean_headers(headers: list) -> list[str]:
    out, seen = [], {}
    for i, h in enumerate(headers):
        name = str(h).strip() if h not in (None, "") else f"column_{i + 1}"
        seen[name] = seen.get(name, 0) + 1
        out.append(name if seen[name] == 1 else f"{name}_{seen[name]}")
    return out


def read_csv(data: bytes) -> tuple[list[str], list[dict]]:
    text = _decode(data)
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    rows = list(csv.reader(io.StringIO(text), dialect))
    rows = [r for r in rows if any(c.strip() for c in r)]
    if not rows:
        raise ImportError_("The file is empty.")
    headers = _clean_headers(rows[0])
    return headers, [dict(zip(headers, r)) for r in rows[1:]]


def read_excel(data: bytes) -> tuple[list[str], list[dict]]:
    try:
        from openpyxl import load_workbook
    except ImportError as exc:  # pragma: no cover
        raise ImportError_("Excel support needs openpyxl: pip install openpyxl") from exc
    try:
        book = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:
        raise ImportError_("This is not a readable .xlsx workbook.") from exc
    sheet = book.worksheets[0]
    rows = [list(r) for r in sheet.iter_rows(values_only=True) if any(c not in (None, "") for c in r)]
    book.close()
    if not rows:
        raise ImportError_("The first sheet is empty.")
    headers = _clean_headers(rows[0])
    return headers, [dict(zip(headers, r)) for r in rows[1:]]


def read_file(file_name: str, data: bytes) -> tuple[str, list[str], list[dict]]:
    """Returns (format, headers, rows). Format is csv, excel or tally_xml."""
    suffix = PurePath(file_name or "").suffix.lower()
    if suffix in (".xlsx", ".xlsm"):
        return ("excel", *read_excel(data))
    if suffix == ".xls":
        raise ImportError_("Old .xls files are not supported. In Excel use File > Save As > .xlsx or .csv.")
    if suffix == ".xml" or data.lstrip()[:5] in (b"<?xml", b"<ENVE"):
        from importers.tally import read_tally_xml
        return ("tally_xml", *read_tally_xml(data))
    if suffix in (".csv", ".txt", ""):
        return ("csv", *read_csv(data))
    raise ImportError_(f"Unsupported file type {suffix}. Use .csv, .xlsx or Tally .xml.")
