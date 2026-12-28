"""Stable, searchable fact sentences derived exclusively from scored claims."""
from __future__ import annotations

import hashlib
import re
from typing import TypedDict

from .claims_stub import get_claims as _get_claims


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
    for claim in claims:
        account_id = str(claim.get("account_id", ""))
        claim_type = str(claim.get("claim_type", "Fact")).strip()
        value = str(claim.get("value", "")).strip()
        source_type = str(claim.get("source_type", "source")).strip().replace("_", " ")
        try:
            age_days = max(0, int(float(claim.get("age_days", 0))))
            confidence = float(claim["confidence"])
        except (KeyError, TypeError, ValueError) as error:
            raise ValueError(f"Claim {claim.get('claim_id', '<unknown>')} has invalid age or confidence") from error

        account_name = str(claim.get("account_name", "Account")).strip() or "Account"
        verb = _CLAIM_VERBS.get(claim_type.lower(), "has")
        state = str(claim.get("state", "Unknown"))
        text = (
            f"{account_name} {verb} {value}, {source_type} {age_days} days ago, "
            f"confidence {confidence:.2f}, state {state}"
        )
        city = str(claim.get("city", "")).strip()
        pin = str(claim.get("pin", "")).strip()
        if city:
            text += f"; {city}"
        if pin:
            text += f", PIN {pin}"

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
                "id": _claim_id(claim),
                "text": text,
                "account_id": account_id,
                "claim_type": claim_type,
                "confidence": confidence,
                "state": state,
            }
        )
    return facts


def get_facts() -> list[Fact]:
    """Load current rule-scored claims and turn them into searchable facts."""
    return build_facts(_get_claims())


def get_fact(fact_id: str) -> Fact | None:
    """Look up one fact by its stable ID."""
    return next((fact for fact in get_facts() if fact["id"] == fact_id), None)
