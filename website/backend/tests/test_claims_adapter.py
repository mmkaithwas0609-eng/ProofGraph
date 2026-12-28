"""Tests for adapting real resolved records into W2 claim rows."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ai.claims import get_claims
from ai.facts import build_facts, get_fact, get_facts
from db import Store


CLAIM_FIELDS = {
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
SOURCE_TYPES = {"gst", "order", "udyam", "tender", "enquiry", "web_session", "job_post"}
STATES = {"Confirmed", "Probable", "Unknown", "Stale"}


def test_real_adapter_emits_scored_source_rows(demo600_store):
    claims = get_claims(demo600_store)

    assert claims
    assert all(set(claim) == CLAIM_FIELDS for claim in claims)
    assert len({claim["claim_id"] for claim in claims}) == len(claims)
    assert all(claim["source_type"] in SOURCE_TYPES for claim in claims)
    assert all(claim["state"] in STATES for claim in claims)
    assert all(0 <= claim["confidence"] <= 1 for claim in claims)
    assert all(not claim["account_id"].startswith("DEMO-") for claim in claims)
    assert any(claim["claim_type"] == "Product purchased" for claim in claims)
    assert any(claim["city"] == "Kochi" for claim in claims)


def test_fact_ids_survive_store_reload_and_fact_lookup(demo600_store):
    before = build_facts(get_claims(demo600_store))
    reloaded_store = Store()
    after = build_facts(get_claims(reloaded_store))
    assert [fact["id"] for fact in before] == [fact["id"] for fact in after]
    assert len({fact["id"] for fact in before}) == len(before)
    assert get_fact(before[0]["id"], reloaded_store) == before[0]


def test_colliding_contract_ids_keep_each_source_location(demo600_store):
    facts = build_facts(get_claims(demo600_store))
    fact = next(
        fact for fact in facts
        if fact["account_id"] == "A_056"
        and fact["claim_type"] == "PAN"
        and "PIN 631001" in fact["text"]
        and "PIN 641001" in fact["text"]
    )
    assert fact["text"].count("PIN ") == 2


def test_uploaded_order_is_visible_to_claims_facts_and_ask(demo600_client, monkeypatch):
    sample_path = Path(__file__).resolve().parents[1] / "eval" / "samples" / "live_demo_orders.csv"
    with sample_path.open("rb") as sample:
        response = demo600_client.post(
            "/api/v1/upload/live",
            files={"file": (sample_path.name, sample, "text/csv")},
            data={"record_type": "order"},
        )

    assert response.status_code == 200
    result = response.json()
    assert result["rows_added"] == 6
    assert result["rows_skipped"] == 0

    store = demo600_client.app.state.store
    facts = get_facts(store)
    uploaded_row = next(row for row in result["rows"] if row["product"])
    assert any(
        fact["account_id"] == uploaded_row["account_id"]
        and uploaded_row["product"].casefold() in fact["text"].casefold()
        and fact["claim_type"] == "Product purchased"
        for fact in facts
    )
    assert get_claims(store)

    from ai import retrieve
    from ai.llm import ChatOutcome
    from ai.vectors import OllamaUnavailable
    from api import routes_ask

    def offline_vectors(*_args, **_kwargs):
        raise OllamaUnavailable("test: vectors offline")

    monkeypatch.setattr(retrieve, "search_vectors", offline_vectors)
    monkeypatch.setattr(
        routes_ask,
        "chat_with_fallback",
        lambda *_args, **_kwargs: ChatOutcome(None, None, "keyword_only", "offline"),
    )
    ask = demo600_client.post(
        "/api/v1/ask",
        json={"question": f"What did {uploaded_row['account_name']} buy {uploaded_row['product']}?"},
    )
    assert ask.status_code == 200
    result = ask.json()
    assert result["mode"] == "keyword_only"
    assert result["llm_status"] == "offline"
    assert any(
        uploaded_row["account_name"].casefold() in hit["text"].casefold()
        and uploaded_row["product"].casefold() in hit["text"].casefold()
        for hit in result["fused_top8"]
    )
