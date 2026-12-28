"""M4 - turn a seller's own files into ProofGraph records.

Supported files:
    .csv               any spreadsheet saved as CSV (UTF-8 or Windows encoding)
    .xlsx              Excel workbook (first sheet, first non-empty row = headers)
    .xml               Tally ledger export (Display > List of Accounts > Export, XML format)

Flow:   read_file() -> suggest_mapping() -> apply_mapping() -> Store.add_records()
"""
from __future__ import annotations

from importers.mapping import FIELDS, PRESETS, apply_mapping, detect_preset, suggest_mapping
from importers.tabular import ImportError_, read_file

__all__ = ["FIELDS", "PRESETS", "ImportError_", "apply_mapping", "detect_preset", "read_file", "suggest_mapping"]
