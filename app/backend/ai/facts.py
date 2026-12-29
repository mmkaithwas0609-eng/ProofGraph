"""Stable, searchable fact sentences derived exclusively from scored claims."""
from __future__ import annotations

import hashlib
import re
from typing import TYPE_CHECKING, TypedDict

from .claims import get_claims as _get_claims

if TYPE_CHECKING:
    from db import Store


class Fact(TypedDict):
    id: str
    text: str
    account_id: str
    claim_type: str
    confidence: float
    state: str


_PRODUCT_TYPES = {"bought", "product purchased", "product interest", "purchase"}
_CLAIM_VERBS = {
    "bought": "bought",
    "product purchased": "bought",
    "product interest": "asked about",
    "purchase": "bought",
    "tender": "has a tender for",
    "hiring": "is hiring for",
    "registered for": "is registered for",
    "website activity": "viewed",
    "udyam registration": "has Udyam registration",
    "gstin": "has GSTIN",
}
_GSTIN = re.compile(r"\b\d{2}[A-Z0-9]{13}\b", re.IGNORECASE)


def _claim_id(claim: dict) -> str:
    parts = (
        claim.get("account_id", ""),
        claim.get("claim_type", ""),
        claim.get("value", ""),
        claim.get("source_type", ""),
        claim.get("observed_at", ""),
    )
    digest = hashlib.sha1("|".join(str(part or "") for part in parts).encode("utf-8")).hexdigest()
    return f"F-{digest[:8]}"


def build_facts(claims: list[dict]) -> list[Fact]:
    """Build one deterministic fact per scored claim and preserve its evidence grade."""
    claims_by_id: dict[str, list[dict]] = {}
    for claim in claims:
        claims_by_id.setdefault(_claim_id(claim), []).append(claim)

    account_context: dict[str, dict[str, list[str]]] = {}
    for claim in claims:
        account_id = str(claim.get("account_id", ""))
        context = account_context.setdefault(account_id, {"gstins": [], "products": []})
        value = str(claim.get("value", "")).strip()
        claim_type = str(claim.get("claim_type", "")).strip().lower()
        if claim_type == "gstin":
            context["gstins"].extend(_GSTIN.findall(value.upper()))
        if claim_type in _PRODUCT_TYPES and value:
            context["products"].append(value)

    facts: list[Fact] = []
    for fact_id, matching_claims in claims_by_id.items():
        claim = matching_claims[0]
        account_id = str(claim.get("account_id", ""))
        claim_type = str(claim.get("claim_type", "Fact")).strip()
        value = str(claim.get("value", "")).strip()
        source_type = str(claim.get("source_type", "source")).strip().replace("_", " ")
        try:
            age_days = max(0, int(float(claim.get("age_days", 0))))
            confidence = float(claim["confidence"])
        except (KeyError, TypeError, ValueError) as error:
            raise ValueError(f"Claim {claim.get('claim_id', '<unknown>')} has invalid age or confidence") from error

        if any(
            str(other.get("account_name", "Account")).strip() != str(claim.get("account_name", "Account")).strip()
            or str(other.get("state", "Unknown")) != str(claim.get("state", "Unknown"))
            or float(other.get("confidence", -1)) != confidence
            or int(float(other.get("age_days", -1))) != age_days
            for other in matching_claims[1:]
        ):
            raise ValueError(f"Claims sharing fact ID {fact_id} have conflicting scored data.")

        account_name = str(claim.get("account_name", "Account")).strip() or "Account"
        verb = _CLAIM_VERBS.get(claim_type.lower(), "has")
        state = str(claim.get("state", "Unknown"))
        text = (
            f"{account_name} {verb} {value}, {source_type} {age_days} days ago, "
            f"confidence {confidence:.2f}, state {state}"
        )
        locations = []
        for matching_claim in matching_claims:
            city = str(matching_claim.get("city", "")).strip()
            pin = str(matching_claim.get("pin", "")).strip()
            location = ", ".join(part for part in (city, f"PIN {pin}" if pin else "") if part)
            if location and location not in locations:
                locations.append(location)
        if len(locations) == 1:
            text += f"; {locations[0]}"
        elif locations:
            text += f"; locations {'; '.join(locations)}"

        context = account_context.get(account_id, {"gstins": [], "products": []})
        gstins = list(dict.fromkeys(context["gstins"]))
        current_gstin = _GSTIN.findall(value.upper()) if claim_type.lower() == "gstin" else []
        for gstin in current_gstin:
            if gstin not in gstins:
                gstins.append(gstin)
        if gstins:
            text += f"; GSTIN {', '.join(gstins)}"
        products = list(dict.fromkeys(context["products"]))
        if products:
            text += f"; related product claims {', '.join(products)}"
        text += "."

        facts.append(
            {
                "id": fact_id,
                "text": text,
                "account_id": account_id,
                "claim_type": claim_type,
                "confidence": confidence,
                "state": state,
                **({"source_url": claim["source_url"]} if claim.get("source_url") else {}),
            }
        )
    return facts


def get_facts(store: Store | None = None) -> list[Fact]:
    """Load current rule-scored claims and turn them into searchable facts, once per change to the data."""
    if store is None or not hasattr(store, "revision"):
        return build_facts(_get_claims(store))
    cached = getattr(store, "_facts", None)
    if cached is None or cached[0] != store.revision:
        cached = store._facts = (store.revision, build_facts(_get_claims(store)))
    return cached[1]


def get_fact(fact_id: str, store: Store | None = None) -> Fact | None:
    """Look up one fact by its stable ID."""
    return next((fact for fact in get_facts(store) if fact["id"] == fact_id), None)
