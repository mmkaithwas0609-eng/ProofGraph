"""Adapt the active W1 records and scored claims to W2's source-row contract."""
from __future__ import annotations

import datetime as dt
import hashlib
import math
from collections import defaultdict

import claims as scoring
import generator
from db import REAL, Store, dataset_name

_FIELDS = {
    "claim_id",
    "account_id",
    "account_name",
    "claim_type",
    "value",
    "source_type",
    "observed_at",
    "age_days",
    "confidence",
    "state",
    "city",
    "pin",
}
# Where a reader can check a real record. Synthetic and uploaded rows have no public page.
SOURCE_URLS = {
    "UDY": "https://www.data.gov.in/resource/list-msme-registered-units-under-udyam",
    "GEM": "https://bidplus.gem.gov.in/all-bids",
    "BUY": "https://bidplus.gem.gov.in/all-bids",
}
_STATE_VALUES = {"Confirmed", "Probable", "Unknown", "Stale"}
_SOURCE_TYPE_MAP = {"job": "job_post", "session": "web_session"}
_PRODUCT_CLAIM_TYPES = {
    "order": "Product purchased",
    "enquiry": "Product interest",
    "tender": "Tender",
    "session": "Website activity",
    "job_post": "Hiring",
    "udyam": "Registered for",
}
_CITY_BY_DISTRICT = {
    district.casefold(): city
    for _, _, city, district, _ in generator.CITIES
    if district
}
_CITY_BY_PIN = {
    pin: city
    for _, _, city, _, pins in generator.CITIES
    for pin in pins
}


def _city(raw: dict) -> str:
    district = str(raw.get("district") or "").strip().casefold()
    if district in _CITY_BY_DISTRICT:
        return _CITY_BY_DISTRICT[district]
    pin = "".join(character for character in str(raw.get("pin") or "") if character.isdigit())
    return _CITY_BY_PIN.get(pin, "")


def _row_id(
    account_id: str,
    claim_type: str,
    value: str,
    source_type: str,
    observed_at: str,
    record_id: str,
) -> str:
    seed = "|".join((account_id, claim_type, value, source_type, observed_at, record_id))
    return f"C-{hashlib.sha1(seed.encode('utf-8')).hexdigest()[:12]}"


def _build_row(
    account_id: str,
    account_name: str,
    claim_type: str,
    value: str,
    source_type: str,
    age_days: int,
    confidence: float,
    state: str,
    record_id: str,
    raw: dict,
) -> dict:
    observed = str(raw.get("interaction_date") or "").strip()
    try:
        observed_at = dt.date.fromisoformat(observed).isoformat()
    except ValueError as error:
        raise ValueError(f"Record {record_id} has no valid interaction_date.") from error
    if not math.isfinite(confidence) or not 0 <= confidence <= 1:
        raise ValueError(f"Record {record_id} has an invalid claims confidence.")
    if state not in _STATE_VALUES:
        raise ValueError(f"Record {record_id} has an invalid claims state: {state!r}.")
    if age_days < 0:
        raise ValueError(f"Record {record_id} has a negative claim age.")
    row = {
        "claim_id": _row_id(account_id, claim_type, value, source_type, observed_at, record_id),
        "account_id": account_id,
        "account_name": account_name,
        "claim_type": claim_type,
        "value": value,
        "source_type": source_type,
        "observed_at": observed_at,
        "age_days": age_days,
        "confidence": confidence,
        "state": state,
        "city": _city(raw),
        "pin": str(raw.get("pin") or "").strip(),
    }
    url = next((link for prefix, link in SOURCE_URLS.items() if record_id.startswith(prefix)), None)
    return {**row, "source_url": url} if url else row


def _source_type(raw: dict, adapted: dict) -> str:
    raw_type = str(raw.get("record_type") or adapted.get("type") or "").strip().lower()
    return _SOURCE_TYPE_MAP.get(raw_type, raw_type)


def get_claims(store: Store | None = None) -> list[dict]:
    """Return scored source rows from the active store, never from the test stub."""
    if store is None:   # scripted evaluation: its questions and gold facts belong to synthetic data
        store = Store("demo600" if dataset_name() == REAL else None)
    active_store = store
    raw_by_id = {row["record_id"]: row for row in active_store.rows}
    adapted_by_id = active_store.rec_by_id
    rows: list[dict] = []
    product_groups: dict[tuple[str, str, str], list[tuple[dict, dict, dict]]] = defaultdict(list)

    for account in active_store.accounts:
        account_id = str(account["account_id"])
        account_name = str(account["legal_name"])
        account_records = account["records"] + account["signals"]
        for claim in scoring.build_claims(account):
            for source in claim["sources"]:
                record_id = str(source["record_id"])
                raw = raw_by_id.get(record_id)
                adapted = adapted_by_id.get(record_id)
                if raw is None or adapted is None:
                    raise ValueError(f"Scored claim references missing source record {record_id}.")
                rows.append(
                    _build_row(
                        account_id,
                        account_name,
                        str(claim["fact"]),
                        str(claim["value"]),
                        _source_type(raw, adapted),
                        int(source["days_ago"]),
                        float(claim["confidence"]),
                        str(claim["state"]),
                        record_id,
                        raw,
                    )
                )

        for adapted in account_records:
            record_id = str(adapted["record_id"])
            raw = raw_by_id.get(record_id)
            if raw is None:
                raise ValueError(f"Resolved account references missing source record {record_id}.")
            source_type = _source_type(raw, adapted)
            claim_type = _PRODUCT_CLAIM_TYPES.get(str(raw.get("record_type") or "").strip().lower())
            value = str(raw.get("product") or "").strip()
            if claim_type and value:
                product_groups[(account_id, claim_type, value)].append((adapted, raw, account))

    for (account_id, claim_type, value), sources in product_groups.items():
        adapted_sources = [source[0] for source in sources]
        confidence = scoring.confidence(adapted_sources)
        state = scoring._cap_state(scoring._state(confidence, adapted_sources), adapted_sources)
        account_name = str(sources[0][2]["legal_name"])
        for adapted, raw, _account in sources:
            record_id = str(adapted["record_id"])
            source_type = _source_type(raw, adapted)
            rows.append(
                _build_row(
                    account_id,
                    account_name,
                    claim_type,
                    value,
                    source_type,
                    int(adapted["days_ago"]),
                    confidence,
                    state,
                    record_id,
                    raw,
                )
            )

    rows.sort(key=lambda row: row["claim_id"])
    if any(set(row) - {"source_url"} != _FIELDS for row in rows):
        raise ValueError("A claim adapter row does not match the W2 contract.")
    return rows
