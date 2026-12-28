"""M4 - read customer ledgers from a Tally XML export.

In Tally: Gateway of Tally > Display More Reports > List of Accounts >
Export (Alt+E) > Format: XML. Each <LEDGER> becomes one row. Ledgers under
Sundry Debtors are customers; other groups are kept with their group name so
the user can filter them out in the column mapping preview.
"""
from __future__ import annotations

from importers.tabular import ImportError_

FIELDS = ("name", "parent", "gstin", "phone", "mobile", "email", "pincode", "state", "address")


def _parse(data: bytes):
    try:
        from defusedxml import ElementTree   # safe against XML bombs and external entities
    except ImportError as exc:  # pragma: no cover
        raise ImportError_("Tally import needs defusedxml: pip install defusedxml") from exc
    try:
        return ElementTree.fromstring(data)
    except Exception as exc:
        raise ImportError_("This is not a readable Tally XML file.") from exc


def _first(el, *tags: str) -> str:
    for tag in tags:
        found = el.find(f".//{tag}")
        if found is not None and (found.text or "").strip():
            return found.text.strip()
    return ""


def read_tally_xml(data: bytes) -> tuple[list[str], list[dict]]:
    root = _parse(data)
    rows = []
    for ledger in root.iter("LEDGER"):
        name = (ledger.get("NAME") or _first(ledger, "NAME")).strip()
        if not name:
            continue
        address = " ".join(a.text.strip() for a in ledger.iter("ADDRESS") if a.text and a.text.strip())
        rows.append({
            "name": name,
            "parent": _first(ledger, "PARENT"),
            "gstin": _first(ledger, "PARTYGSTIN", "GSTIN"),
            "phone": _first(ledger, "LEDGERPHONE"),
            "mobile": _first(ledger, "LEDGERMOBILE"),
            "email": _first(ledger, "EMAIL"),
            "pincode": _first(ledger, "PINCODE"),
            "state": _first(ledger, "LEDSTATENAME", "STATENAME"),
            "address": address,
        })
    if not rows:
        raise ImportError_("No <LEDGER> entries found. Export 'List of Accounts' from Tally in XML format.")
    return list(FIELDS), rows
