"""Grounded-answer validation and evaluation-contract tests."""
import json
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ai import grounding
from ai.facts import get_facts
from ai.llm import ChatOutcome, chat
from ai.vectors import OllamaUnavailable
from eval.make_questions import QUESTIONS_PATH, make_questions
from eval import run_eval as evaluator
from eval.run_eval import answer_is_correct


FACT_ID = "F-1234abcd"
FACT = {
    "id": FACT_ID,
    "text": "Acme Robotics bought Flight controllers, order 30 days ago, confidence 0.85, state Confirmed; Pune, PIN 411038; GSTIN 27AAEPM2468K1Z4; related product claims Flight controllers.",
    "account_id": "A1",
    "claim_type": "Product purchased",
    "confidence": 0.8,
    "state": "Confirmed",
}


def embedding_map(texts, model):
    return {
        text: np.asarray([1.0, 0.0] if "state Confirmed" in text else [0.8, 0.6], dtype=np.float32)
        for text in texts
    }


def test_invented_number_is_removed(monkeypatch):
    monkeypatch.setattr(grounding, "embed_texts", embedding_map)
    result = grounding.ground_answer(
        f"Acme Robotics bought 42 Flight controllers [{FACT_ID}].",
        [FACT],
        "test-model",
    )
    assert result["answer_sentences"][0]["kept"] is False
    assert "number is not in cited facts: 42" == result["answer_sentences"][0]["reason"]


def test_sentence_without_citation_is_removed():
    result = grounding.ground_answer("Acme Robotics bought Flight controllers.", [FACT], "test-model")
    assert result["answer_sentences"][0]["kept"] is False
    assert result["answer_sentences"][0]["reason"] == "no citation"


def test_unknown_citation_is_removed(monkeypatch):
    monkeypatch.setattr(grounding, "embed_texts", embedding_map)
    result = grounding.ground_answer(
        "Acme Robotics bought Flight controllers [F-deadbeef].",
        [FACT],
        "test-model",
    )
    assert result["answer_sentences"][0]["kept"] is False
    assert result["answer_sentences"][0]["reason"] == "cites a fact that was not provided"


def test_groundedness_faithfulness_and_assurance_arithmetic(monkeypatch):
    monkeypatch.setattr(grounding, "embed_texts", embedding_map)
    result = grounding.ground_answer(
        f"Acme Robotics bought Flight controllers [{FACT_ID}]. This has no citation.",
        [FACT],
        "test-model",
    )
    assert result["groundedness"] == pytest.approx(0.5)
    assert result["faithfulness"] == pytest.approx(0.8)
    assert result["assurance"] == pytest.approx(0.4)


def test_model_threshold_override_is_used(monkeypatch):
    monkeypatch.setattr(
        grounding,
        "embed_texts",
        lambda texts, model: {
            text: np.asarray([0.7, 0.7141428], dtype=np.float32)
            if "state Confirmed" not in text
            else np.asarray([1.0, 0.0], dtype=np.float32)
            for text in texts
        },
    )
    answer = f"Acme Robotics bought Flight controllers [{FACT_ID}]."
    default = grounding.ground_answer(answer, [FACT], "test-model")
    overridden = grounding.ground_answer(
        answer,
        [FACT],
        "test-model",
        threshold_overrides={"test-model": 0.65},
    )
    assert default["answer_sentences"][0]["kept"] is False
    assert overridden["answer_sentences"][0]["kept"] is True


def test_no_kept_sentence_can_lack_a_valid_cited_fact(monkeypatch):
    monkeypatch.setattr(grounding, "embed_texts", embedding_map)
    result = grounding.ground_answer(
        f"Acme Robotics bought Flight controllers [{FACT_ID}]. Unsupported claim.",
        [FACT],
        "test-model",
    )
    valid_ids = {FACT_ID}
    assert all(
        not sentence["kept"]
        or (sentence["fact_ids"] and set(sentence["fact_ids"]).issubset(valid_ids))
        for sentence in result["answer_sentences"]
    )


def test_question_gold_ids_exist_and_schema_is_exact(demo600_store):
    facts = get_facts(demo600_store)
    current_ids = {fact["id"] for fact in facts}
    questions = json.loads(QUESTIONS_PATH.read_text(encoding="utf-8"))
    assert len(questions) == 30
    assert all(set(question) == {"id", "question", "type", "gold_fact_ids", "expected_terms"} for question in questions)
    assert all(gold_id in current_ids for question in questions for gold_id in question["gold_fact_ids"])
    fact_by_id = {fact["id"]: fact for fact in facts}
    for question in questions:
        gold_text = " ".join(fact_by_id[fact_id]["text"].casefold() for fact_id in question["gold_fact_ids"])
        assert all(term.casefold() in gold_text for term in question["expected_terms"])
    assert len(make_questions(facts)) == 30


def test_answer_accuracy_requires_a_gold_citation_and_every_expected_term():
    question = {"gold_fact_ids": [FACT_ID], "expected_terms": ["Acme Robotics", "Flight controllers"]}
    kept = [{"kept": True, "fact_ids": [FACT_ID], "text": f"Acme Robotics bought Flight controllers [{FACT_ID}]."}]
    assert answer_is_correct(question, kept)
    assert not answer_is_correct(question, [{"kept": False, "fact_ids": [FACT_ID], "text": kept[0]["text"]}])


def test_evaluate_reports_offline_status_and_metric_shapes(monkeypatch):
    questions = json.loads(QUESTIONS_PATH.read_text(encoding="utf-8"))
    matching_fact = {**FACT, "id": questions[0]["gold_fact_ids"][0]}
    monkeypatch.setattr(evaluator, "get_facts", lambda: [matching_fact])
    monkeypatch.setattr(evaluator, "embed_texts", lambda *args, **kwargs: {})
    monkeypatch.setattr(
        evaluator,
        "hybrid",
        lambda *args, **kwargs: {"fused_top8": [{"fact_id": questions[0]["gold_fact_ids"][0]}]},
    )
    monkeypatch.setattr(
        evaluator,
        "chat",
        lambda *args, **kwargs: (_ for _ in ()).throw(OllamaUnavailable("offline")),
    )
    result = evaluator.evaluate("test-vector", "test-llm")
    assert result["questions"] == 30
    assert result["answer_accuracy"] == "0 of 30"
    assert result["hit@8"] == pytest.approx(1 / 30)
    assert result["ollama_offline"] is True
    assert result["processed"] == 30
    assert result["completed"] == 0
    assert result["chat_attempted"] == 30
    assert result["complete"] is False
    assert result["groundedness"] is None
    assert len(result["errors"]) == 30


def test_chat_sends_non_streaming_deterministic_local_request(monkeypatch):
    import httpx
    from ai import llm

    requests = []
    timeouts = []

    def handler(request):
        requests.append((request.url.path, json.loads(request.content)))
        return httpx.Response(200, json={"message": {"content": "grounded answer"}})

    original_client = httpx.Client
    monkeypatch.setattr(llm, "_ollama_url", lambda: "http://localhost:11434")

    def mock_client(timeout):
        timeouts.append(timeout)
        return original_client(transport=httpx.MockTransport(handler), timeout=timeout)

    monkeypatch.setattr(
        llm.httpx,
        "Client",
        mock_client,
    )
    assert chat("local-model", "system text", "user text") == "grounded answer"
    path, body = requests[0]
    assert path == "/api/chat"
    assert body["stream"] is False
    assert body["options"] == {"temperature": 0, "num_ctx": 4096, "num_predict": 192}
    assert timeouts[0].read == 180
    assert body["messages"] == [
        {"role": "system", "content": "system text"},
        {"role": "user", "content": "user text"},
    ]


def test_ask_route_returns_keyword_only_when_ollama_is_offline(monkeypatch):
    from api import routes_ask

    facts = [FACT]
    monkeypatch.setattr(routes_ask, "get_facts", lambda _store: facts)
    monkeypatch.setattr(
        routes_ask,
        "hybrid",
        lambda *args, **kwargs: {
            "mode": "hybrid",
            "vector_model": "test-model",
            "keyword_hits": [{"fact_id": FACT_ID, "bm25_raw": 1.0, "bm25_scaled": 1.0, "matched_terms": []}],
            "vector_hits": [{"fact_id": FACT_ID, "cosine_raw": 0.9, "cosine_scaled": 1.0}],
            "fused_top8": [{"fact_id": FACT_ID, "bm25_raw": 1.0, "bm25_scaled": 1.0, "cosine_raw": 0.9, "cosine_scaled": 1.0, "fused_raw": 1.0, "fused_scaled": 1.0, "matched_terms": []}],
        },
    )
    monkeypatch.setattr(
        routes_ask,
        "chat_with_fallback",
        lambda *args, **kwargs: ChatOutcome(None, None, "keyword_only", "offline"),
    )
    response = routes_ask.ask(
        routes_ask.AskRequest(question="What was bought?", vector_model="test-model"),
        store=None,
    )
    assert response["mode"] == "keyword_only"
    assert response["llm_status"] == "offline"
    assert response["fallback_used"] == "keyword_only"
    assert response["vector_hits"] == []
    assert response["fused_top8"][0]["cosine_raw"] is None
    assert response["answer_sentences"] == []


def test_ask_route_reports_local_llm_fallback(monkeypatch):
    from api import routes_ask

    monkeypatch.setattr(routes_ask, "get_facts", lambda _store: [FACT])
    monkeypatch.setattr(
        routes_ask,
        "hybrid",
        lambda *args, **kwargs: {
            "mode": "hybrid",
            "keyword_hits": [],
            "vector_hits": [],
            "fused_top8": [{"fact_id": FACT_ID}],
        },
    )
    monkeypatch.setattr(
        routes_ask,
        "chat_with_fallback",
        lambda *args, **kwargs: ChatOutcome("grounded", "llama3.2:3b", "local_llama3.2:3b"),
    )
    monkeypatch.setattr(
        routes_ask,
        "ground_answer",
        lambda *args, **kwargs: {
            "answer_sentences": [{"text": "grounded", "fact_ids": [FACT_ID], "kept": True, "reason": "grounded"}],
            "final_answer": "grounded",
            "groundedness": 1.0,
            "faithfulness": 0.9,
            "assurance": 0.8,
        },
    )

    response = routes_ask.ask(
        routes_ask.AskRequest(question="What was bought?", vector_model="test-model"),
        store=None,
    )

    assert response["llm"] == "llama3.2:3b"
    assert response["fallback_used"] == "local_llama3.2:3b"
    assert response["llm_status"] == "online"
