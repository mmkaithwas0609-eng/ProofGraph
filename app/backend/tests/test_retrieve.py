"""Unit and opt-in local integration tests for W2 hybrid retrieval."""
import hashlib
import json
import sys
from pathlib import Path

import httpx
import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ai import retrieve, vectors
from ai.claims_stub import get_claims
from ai.facts import build_facts, get_facts
from ai.keyword import KeywordIndex, clean_name, expand_query, repair_query_tokens, tokenize


def test_fact_ids_are_deterministic_from_the_contract_fields():
    claim = {
        "account_id": "A1",
        "claim_type": "Purchase",
        "value": "Flight controller",
        "source_type": "order",
        "observed_at": "2026-12-01",
        "account_name": "Acme Robotics",
        "confidence": 0.85,
        "state": "Confirmed",
    }
    expected = "F-" + hashlib.sha1(b"A1|Purchase|Flight controller|order|2026-12-01").hexdigest()[:8]
    assert build_facts([claim]) == build_facts([claim])
    assert build_facts([claim])[0]["id"] == expected


def test_fact_sentence_contains_city_pin_gstin_and_product_context():
    claims = get_claims()
    facts = build_facts(claims)
    assert len(facts) == len(claims)
    assert all(fact["id"].startswith("F-") for fact in facts)
    assert all({"id", "text", "account_id", "claim_type", "confidence", "state"} == set(fact) for fact in facts)
    pune_purchase = next(
        fact for fact in facts
        if fact["account_id"] == "DEMO-003" and fact["claim_type"] == "Product purchased"
    )
    assert "PIN 411038" in pune_purchase["text"]
    assert "GSTIN 27AAEPM2468K1Z4" in pune_purchase["text"]
    assert "Flight controllers" in pune_purchase["text"]


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("M/s Sri Acme Pvt. Ltd.", "sri acme private limited"),
        ("Shri Acme Private Limited", "sri acme private limited"),
        ("Shree Acme Pvt Ltd", "sri acme private limited"),
        ("Acme, Inc.!", "acme inc"),
    ],
)
def test_company_name_cleaner(name, expected):
    assert clean_name(name) == expected


def test_tokenizer_preserves_gstin_and_pin_tokens():
    tokens = tokenize("GSTIN 27AAEPM2468K1Z4, PIN 411038")
    assert "27aaepm2468k1z4" in tokens
    assert "411038" in tokens


def test_query_normalization_removes_question_filler_and_expands_claim_intent():
    query = "What product interest is on record for Delta Electronics Private Limited?"
    assert expand_query(query) == "What asked about is on record for Delta Electronics Private Limited?"
    assert "is" not in repair_query_tokens(query, {"is", "delta", "electronics", "private", "limited", "asked", "about"})


def test_reviewed_demo600_questions_hit_keyword_top_eight(demo600_store):
    questions_path = Path(__file__).resolve().parents[1] / "eval" / "questions.json"
    questions = json.loads(questions_path.read_text(encoding="utf-8"))
    facts = get_facts(demo600_store)
    misses = [
        question["id"]
        for question in questions
        if not {
            hit["fact_id"]
            for hit in retrieve.search_keyword(question["question"], facts, k=8)
        }.intersection(question["gold_fact_ids"])
    ]
    assert misses == []


def test_fc_board_synonym_expands_for_keyword_and_vector_search(monkeypatch):
    facts = [
        {"id": "F-FLIGHT", "text": "Flight controller order", "account_id": "A1", "claim_type": "purchase", "confidence": 0.9, "state": "Confirmed"},
        {"id": "F-BOARD", "text": "Controller board order", "account_id": "A2", "claim_type": "purchase", "confidence": 0.9, "state": "Confirmed"},
    ]
    assert expand_query("Which customer bought an FC board?") == "Which customer bought a flight controller?"

    def fake_embed_texts(texts, model):
        assert "flight controller" in texts
        return {
            "FC board": np.array([1.0, 0.0], dtype=np.float32),
            "flight controller": np.array([0.0, 1.0], dtype=np.float32),
            "Flight controller order": np.array([0.0, 1.0], dtype=np.float32),
            "Controller board order": np.array([0.9, 0.1], dtype=np.float32),
        }

    monkeypatch.setattr(vectors, "embed_texts", fake_embed_texts)
    hits = vectors.search_vectors("FC board", facts, "test-model", k=2)
    assert hits[0]["fact_id"] == "F-FLIGHT"


def test_min_max_scaling_and_equal_scores():
    assert retrieve.min_max_scale([]) == []
    assert retrieve.min_max_scale([5, 5, 5]) == [0, 0, 0]
    assert retrieve.min_max_scale([-2, 0, 2]) == [0, 0.5, 1]


def test_alpha_fusion_arithmetic():
    assert retrieve.fuse_scores(0.8, 0.5, 0.6) == pytest.approx(0.68)
    assert retrieve.DEFAULT_ALPHA == pytest.approx(0.3)


def test_hybrid_scales_union_then_fuses_raw_scores(monkeypatch):
    facts = [
        {"id": "F-A", "text": "a", "account_id": "A", "claim_type": "x", "confidence": 0.8, "state": "Probable"},
        {"id": "F-B", "text": "b", "account_id": "B", "claim_type": "x", "confidence": 0.9, "state": "Confirmed"},
    ]
    monkeypatch.setattr(retrieve, "search_keyword", lambda *args, **kwargs: [
        {"fact_id": "F-A", "bm25_raw": 1.0, "matched_terms": ["x"]},
        {"fact_id": "F-B", "bm25_raw": 3.0, "matched_terms": ["x"]},
    ])
    monkeypatch.setattr(retrieve, "search_vectors", lambda *args, **kwargs: [
        {"fact_id": "F-A", "cosine_raw": 0.2},
        {"fact_id": "F-B", "cosine_raw": 0.8},
    ])
    result = retrieve.hybrid("question", "test-model", facts=facts)
    assert result["mode"] == "hybrid"
    assert result["alpha"] == pytest.approx(0.3)
    assert result["fused_top8"][0]["fact_id"] == "F-B"
    assert result["fused_top8"][0]["fused_raw"] == pytest.approx(1.0)
    assert result["fused_top8"][1]["fused_raw"] == pytest.approx(0.0)


def test_keyword_typo_repair_and_keyword_only_fallback(monkeypatch):
    facts = build_facts(get_claims())
    index = KeywordIndex(facts)
    assert index.search("fligt controler", k=5)

    def unavailable(*args, **kwargs):
        raise vectors.OllamaUnavailable("test: Ollama offline")

    monkeypatch.setattr(retrieve, "search_vectors", unavailable)
    result = retrieve.hybrid("who bought flight controllers in Pune", facts=facts)
    assert result["mode"] == "keyword_only"
    winner = next(fact for fact in facts if fact["id"] == result["fused_top8"][0]["fact_id"])
    assert winner["account_id"] == "DEMO-003"
    assert winner["claim_type"] == "Product purchased"


def test_vector_embeddings_are_normalized_and_reused_from_sqlite(monkeypatch, tmp_path):
    cache = vectors.VectorCache(tmp_path / "vector_cache.db")
    calls = []

    def fake_embed(client, model, texts):
        calls.append((model, list(texts)))
        return [[3.0, 4.0] for _ in texts]

    monkeypatch.setattr(vectors, "_embed_batch", fake_embed)
    first = vectors.embed_texts(["flight controller"], "test-model", cache=cache)
    assert np.linalg.norm(first["flight controller"]) == pytest.approx(1.0)
    monkeypatch.setattr(vectors, "_embed_batch", lambda *args: pytest.fail("cache should avoid Ollama"))
    second = vectors.embed_texts(["flight controller"], "test-model", cache=cache)
    assert second["flight controller"].tolist() == first["flight controller"].tolist()
    assert calls == [("test-model", ["flight controller"])]


def test_nomic_embeddings_use_query_and_document_task_prefixes(monkeypatch):
    captured = []

    def fake_embed_texts(texts, model):
        captured.extend(texts)
        return {
            text: np.asarray([1.0, 0.0], dtype=np.float32)
            for text in texts
        }

    monkeypatch.setattr(vectors, "embed_texts", fake_embed_texts)
    queries, documents = vectors.embed_search_texts(
        ["Who bought flight controllers?"],
        ["Acme Robotics bought flight controllers."],
        "nomic-embed-text",
    )
    assert captured == [
        "search_query: Who bought flight controllers?",
        "search_document: Acme Robotics bought flight controllers.",
    ]
    assert list(queries) == ["Who bought flight controllers?"]
    assert list(documents) == ["Acme Robotics bought flight controllers."]


def test_legacy_ollama_embeddings_endpoint_fallback():
    paths = []

    def handler(request):
        paths.append(request.url.path)
        if request.url.path == "/api/embed":
            return httpx.Response(404)
        body = json.loads(request.content)
        assert body["model"] == "test-model"
        return httpx.Response(200, json={"embedding": [1.0, 0.0]})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        result = vectors._embed_batch(client, "test-model", ["first", "second"])
    assert result == [[1.0, 0.0], [1.0, 0.0]]
    assert paths == ["/api/embed", "/api/embeddings", "/api/embeddings"]


def test_missing_model_does_not_trigger_legacy_endpoint_fallback():
    paths = []

    def handler(request):
        paths.append(request.url.path)
        return httpx.Response(404, json={"error": "model 'nomic-embed-text' not found"})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(vectors.OllamaUnavailable, match="embedding model is unavailable"):
            vectors._embed_batch(client, "nomic-embed-text", ["one", "two"])
    assert paths == ["/api/embed"]


@pytest.mark.integration
def test_fc_board_vector_search_finds_flight_controller_when_ollama_is_available(demo600_store):
    facts = get_facts(demo600_store)
    try:
        hits = vectors.search_vectors("FC board", facts, vectors.DEFAULT_VECTOR_MODEL, k=50)
    except vectors.OllamaUnavailable as error:
        pytest.skip(f"local Ollama embeddings unavailable: {error}")
    fact_by_id = {fact["id"]: fact for fact in facts}
    assert any("flight controller" in fact_by_id[hit["fact_id"]]["text"].lower() for hit in hits[:8])
