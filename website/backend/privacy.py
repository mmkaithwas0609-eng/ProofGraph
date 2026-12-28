"""M4 - DPDP data-principal requests: find a person across records, erase them, issue a receipt.

A "person" is a personal mailbox: a Gmail enquiry contact or a named web user.
Role mailboxes such as accounts@company.in and business identifiers (GSTIN, PAN,
company name, registered address) are not personal data and are kept.
"""
from __future__ import annotations

import datetime as dt
import re

from db import IST, Store, person_key, person_of

PURPOSE = {
    "order": "Fulfilment and invoicing",
    "enquiry": "Replying to an enquiry",
    "session": "Website analytics",
}
KEPT = "Business identifiers (GSTIN, PAN, company name) are not personal data"


def _fields(row: dict) -> list[str]:
    """Personal fields this record holds for its mailbox owner."""
    fields = ["email"]
    if row["record_type"] == "enquiry" and row["phone"]:
        fields.append("phone")
    if row["record_type"] == "session" and row["ip_address"]:
        fields.append("ip")
    return fields


def _people(store: Store) -> dict[str, dict]:
    people: dict[str, dict] = {}
    for row in store.rows:
        email = (row["email"] or "").strip().lower()
        name = person_of(email)
        if not name:
            continue
        key = person_key(email)
        person = people.setdefault(key, {"person_key": key, "name": name, "email": email, "phones": set(), "records": []})
        if row["phone"]:
            person["phones"].add(re.sub(r"\D", "", row["phone"]))
        person["records"].append({
            "record_id": row["record_id"], "type": "job" if row["record_type"] == "job_post" else row["record_type"],
            "fields": _fields(row), "purpose": PURPOSE.get(row["record_type"], "Sales follow-up"),
        })
    return people


def find_person(store: Store, q: str) -> list[dict]:
    raw = (q or "").strip().lower()
    digits = re.sub(r"\D", "", raw)
    if len(raw) < 3:
        return []
    with store.lock:
        hits = [
            p for p in _people(store).values()
            if raw in p["name"].lower() or raw in p["email"]
            or (len(digits) >= 6 and any(digits in ph for ph in p["phones"]))
        ]
    hits.sort(key=lambda p: p["name"])
    return [{"person_key": p["person_key"], "name": p["name"], "records": p["records"]} for p in hits[:10]]


def erase_person(store: Store, key: str) -> dict | None:
    with store.lock:
        person = _people(store).get(key)
        if person is None:
            return None
        erased: set[str] = set()
        with store.con:
            for rec in person["records"]:
                row = next(r for r in store.rows if r["record_id"] == rec["record_id"])
                updates = {"email": "", "email_domain": ""}
                if "phone" in rec["fields"]:
                    updates["phone"] = ""
                if "ip" in rec["fields"]:
                    updates["ip_address"] = ""
                erased.update({"person", *rec["fields"]})
                store.con.execute(
                    f"UPDATE records SET {', '.join(k + ' = ?' for k in updates)} WHERE record_id = ?",
                    (*updates.values(), row["record_id"]),
                )
        receipt = {
            "receipt_id": store.next_receipt(),
            "time": dt.datetime.now(IST).isoformat(timespec="seconds"),
            "person_key": key,
            "records_changed": len(person["records"]),
            "fields_erased": sorted(erased),
            "kept": KEPT,
        }
        with store.con:
            store.con.execute("INSERT INTO receipts (receipt_id, time, person_key, records_changed, fields_erased)"
                              " VALUES (?, ?, ?, ?, ?)",
                              (receipt["receipt_id"], receipt["time"], key, receipt["records_changed"],
                               ",".join(receipt["fields_erased"])))
        store.rebuild()
        return receipt
