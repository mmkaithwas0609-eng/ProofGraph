"""Contract tests for the W2 fake-claims provider."""
import sys
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ai.claims_stub import REFERENCE_DATE, get_claims
from ai.facts import build_facts


CLAIM_FIELDS = {
    "claim_id", "account_id", "account_name", "claim_type", "value",
    "source_type", "observed_at", "age_days", "confidence", "state",
    "city", "pin",
}


def test_stub_returns_forty_rows_in_the_shared_contract():
    claims = get_claims()

    assert len(claims) == 40
    assert all(set(claim) == CLAIM_FIELDS for claim in claims)
    assert len({claim["claim_id"] for claim in claims}) == len(claims)
    assert all(0 <= claim["confidence"] <= 1 for claim in claims)
    assert all(claim["state"] in {"Confirmed", "Probable", "Unknown", "Stale"} for claim in claims)
    assert all(claim["source_type"] in {
        "gst", "order", "udyam", "tender", "enquiry", "web_session", "job_post",
    } for claim in claims)


def test_stub_has_requested_examples_and_consistent_dates():
    claims = get_claims()
    by_id = {claim["claim_id"]: claim for claim in claims}

    assert any("Flight controllers" in claim["value"] and claim["city"] == "Pune" for claim in claims)
    assert any("BLDC motors" in claim["value"] for claim in claims)
    assert any(claim["claim_type"] == "GSTIN" for claim in claims)
    assert any(claim["source_type"] == "tender" for claim in claims)
    stale = next(claim for claim in claims if claim["state"] == "Stale")
    assert stale["source_type"] == "web_session"
    assert stale["age_days"] == 190
    assert date.fromisoformat(stale["observed_at"]) == REFERENCE_DATE - timedelta(days=190)
    assert len(by_id) == len(claims)


def test_facts_uses_the_configured_claim_provider():
    facts = build_facts(get_claims())
    assert len(facts) == len(get_claims())
    assert all(fact["id"].startswith("F-") and fact["text"] for fact in facts)
