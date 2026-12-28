"""M4 - map a file's columns onto ProofGraph fields, then clean every row.

A mapping is {our_field: header} or {our_field: [header, fallback_header, ...]};
the first non-empty column wins. Example for an IndiaMART lead export:

    {"company_name": ["SENDER_COMPANY", "SENDER_NAME"], "phone": "SENDER_MOBILE",
     "email": "SENDER_EMAIL", "pin": "SENDER_PINCODE", "product": "QUERY_PRODUCT_NAME",
     "interaction_date": "QUERY_TIME"}
"""
from __future__ import annotations

import datetime as dt
import re

from common import pin_district
from importers import normalise as n

FIELDS = ("company_name", "gstin", "pan", "phone", "email", "pin", "district", "state", "product", "interaction_date")
RECORD_TYPES = ("order", "enquiry", "gst", "udyam", "session", "tender", "job_post")

SYNONYMS = {
    "company_name": ("company", "company name", "party", "party name", "customer", "customer name", "firm",
                     "business name", "ledger", "ledger name", "name", "sender_company", "buyer"),
    "gstin": ("gstin", "gst", "gst no", "gst number", "gstin/uin", "partygstin", "gstin no"),
    "pan": ("pan", "pan no", "pan number"),
    "phone": ("phone", "mobile", "mobile no", "phone no", "contact", "contact no", "sender_mobile", "whatsapp", "tel"),
    "email": ("email", "e-mail", "email id", "mail", "sender_email"),
    "pin": ("pin", "pincode", "pin code", "postal code", "zip", "sender_pincode"),
    "district": ("district", "city", "sender_city"),
    "state": ("state", "state name", "sender_state", "ledstatename"),
    "product": ("product", "item", "item name", "product name", "query_product_name", "stock item"),
    "interaction_date": ("date", "order date", "invoice date", "voucher date", "query_time", "enquiry date", "created"),
}

PRESETS = {
    "indiamart": {
        "signature": {"SENDER_MOBILE", "QUERY_PRODUCT_NAME"},
        "record_type": "enquiry",
        "mapping": {"company_name": ["SENDER_COMPANY", "SENDER_NAME"], "phone": "SENDER_MOBILE",
                    "email": "SENDER_EMAIL", "pin": "SENDER_PINCODE", "district": "SENDER_CITY",
                    "state": "SENDER_STATE", "product": "QUERY_PRODUCT_NAME", "interaction_date": "QUERY_TIME"},
    },
    "tally_sales_register": {
        "signature": {"Voucher No", "Party Name"},
        "record_type": "order",
        "mapping": {"company_name": "Party Name", "gstin": "GSTIN/UIN", "product": "Item Name",
                    "pin": "Pincode", "state": "State", "interaction_date": "Date"},
    },
    "indiamart_export": {
        "signature": {"Query ID", "Mobile"},
        "record_type": "enquiry",
        "mapping": {"company_name": "Company", "phone": "Mobile", "email": "Email", "product": "Product",
                    "district": "City", "pin": "Pincode", "interaction_date": "Query Date"},
    },
    "tally_ledger": {
        "signature": {"name", "parent", "gstin", "mobile"},
        "record_type": "order",
        "mapping": {"company_name": "name", "gstin": "gstin", "phone": ["mobile", "phone"], "email": "email",
                    "pin": "pincode", "state": "state"},
    },
}


def _key(header: str) -> str:
    return re.sub(r"[^a-z0-9/]+", " ", str(header).lower()).strip()


def detect_preset(headers: list[str]) -> str | None:
    have = set(headers)
    for name, preset in PRESETS.items():
        if preset["signature"] <= have:
            return name
    return None


def suggest_mapping(headers: list[str]) -> tuple[str | None, dict, str | None]:
    """Returns (preset name or None, mapping, suggested record_type or None)."""
    preset = detect_preset(headers)
    if preset:
        p = PRESETS[preset]
        have = set(headers)
        mapping = {}
        for field, source in p["mapping"].items():   # keep only columns this file really has
            present = [h for h in ([source] if isinstance(source, str) else source) if h in have]
            if present:
                mapping[field] = present[0] if len(present) == 1 else present
        return preset, mapping, p["record_type"]
    mapping = {}
    keyed = {_key(h): h for h in headers}
    for field, words in SYNONYMS.items():
        for word in words:
            if _key(word) in keyed and keyed[_key(word)] not in mapping.values():
                mapping[field] = keyed[_key(word)]
                break
    return None, mapping, None


def _pick(row: dict, source) -> object:
    for header in ([source] if isinstance(source, str) else list(source or [])):
        value = row.get(header)
        if value not in (None, "") and str(value).strip():
            return value
    return None


def apply_mapping(rows: list[dict], mapping: dict, record_type: str, today: dt.date | None = None,
                  parent_filter: str | None = None) -> tuple[list[dict], list[dict]]:
    """Clean every row. Returns (records, skipped) where skipped = [{line, reason}].
    Line numbers count the header as line 1, like a spreadsheet."""
    if record_type not in RECORD_TYPES:
        raise ValueError(f"record_type must be one of {', '.join(RECORD_TYPES)}")
    unknown = set(mapping) - set(FIELDS)
    if unknown:
        raise ValueError(f"Unknown fields in mapping: {', '.join(sorted(unknown))}")
    if "company_name" not in mapping:
        raise ValueError("Map a column to company_name.")
    today = today or dt.date.today()
    records, skipped, seen = [], [], set()
    for line, row in enumerate(rows, start=2):
        if parent_filter and str(row.get("parent", "")).strip().lower() != parent_filter.lower():
            skipped.append({"line": line, "reason": f"Ledger group is not {parent_filter}"})
            continue
        name = n.text(_pick(row, mapping.get("company_name")))
        if not name:
            skipped.append({"line": line, "reason": "No company name"})
            continue
        gstin = n.gstin(_pick(row, mapping.get("gstin")))
        email = n.email(_pick(row, mapping.get("email")))
        phone = n.phone(_pick(row, mapping.get("phone")))
        pin = n.pin(_pick(row, mapping.get("pin")))
        if not (gstin or phone or email or pin):
            skipped.append({"line": line, "reason": "No GSTIN, phone, email or PIN to match on"})
            continue
        area = pin_district(pin) if pin else None
        record = {
            "record_type": record_type,
            "company_name": name,
            "gstin": gstin,
            "pan": n.pan(_pick(row, mapping.get("pan")), gstin),
            "phone": phone,
            "email": email,
            "email_domain": n.domain(email),
            "pin": pin,
            "district": n.text(_pick(row, mapping.get("district"))) or (area or {}).get("district", ""),
            "state": n.text(_pick(row, mapping.get("state"))) or (area or {}).get("state", ""),
            "ip_address": "",
            "product": n.text(_pick(row, mapping.get("product"))),
            "interaction_date": n.date(_pick(row, mapping.get("interaction_date"))) or today.isoformat(),
        }
        key = tuple(record.values())
        if key in seen:
            skipped.append({"line": line, "reason": "Duplicate of an earlier row in this file"})
            continue
        seen.add(key)
        records.append(record)
    return records, skipped
