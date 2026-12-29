import json
import sys
from pathlib import Path

import httpx
import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ai import llm, vectors
from ai.vectors import VectorCache


def use_mock_transport(monkeypatch, handler):
    transport = httpx.MockTransport(handler)
    monkeypatch.setattr(
        llm,
        "_client_factory",
        lambda timeout: httpx.Client(transport=transport, timeout=timeout),
    )
    monkeypatch.setattr(llm, "_CIRCUIT_UNTIL", {})


def test_wifi_failure_to_p15_falls_back_to_local_llama(monkeypatch):
    requests = []

    def handler(request):
        requests.append((request.method, request.url.port, request.url.path))
        if request.url.port == 11435:
            raise httpx.ConnectError("P15 Wi-Fi is unavailable", request=request)
        if request.method == "GET":
            return httpx.Response(200, json={"models": [{"name": "llama3.2:3b"}]})
        return httpx.Response(200, json={"message": {"content": "local answer"}}, request=request)

    use_mock_transport(monkeypatch, handler)
    monkeypatch.setattr(llm, "_ollama_url", lambda: "http://127.0.0.1:11435")

    result = llm.chat_with_fallback("qwen2.5:3b", "system", "question")

    assert result.text == "local answer"
    assert result.model == "llama3.2:3b"
    assert result.fallback_used == "local_llama3.2:3b"
    assert requests == [
        ("GET", 11435, "/api/tags"),
        ("GET", 11434, "/api/tags"),
        ("POST", 11434, "/api/chat"),
    ]


def test_ollama_not_running_returns_keyword_only(monkeypatch):
    requests = []

    def handler(request):
        requests.append((request.method, request.url.path))
        raise httpx.ConnectError("Ollama is not running", request=request)

    use_mock_transport(monkeypatch, handler)
    monkeypatch.setattr(llm, "_ollama_url", lambda: llm.LOCAL_OLLAMA_URL)

    result = llm.chat_with_fallback("qwen2.5:3b", "system", "question")

    assert result.text is None
    assert result.fallback_used == "keyword_only"
    assert requests == [("GET", "/api/tags")]


def test_slow_vector_model_returns_cached_embeddings_without_network(tmp_path, monkeypatch):
    model = "slow-vector-model"
    query = "flight controllers in Pune"
    fact = {"id": "F-1234abcd", "text": "Flight controllers, Pune"}
    cache = VectorCache(tmp_path / "vectors.sqlite")
    cache.put_many(
        model,
        {
            query: np.asarray([1.0, 0.0], dtype=np.float32),
            fact["text"]: np.asarray([0.8, 0.6], dtype=np.float32),
        },
    )
    monkeypatch.setattr(vectors, "VectorCache", lambda: cache)
    monkeypatch.setattr(
        vectors,
        "_ollama_url",
        lambda: pytest.fail("cached vectors must not contact the slow model"),
    )

    hits = vectors.search_vectors(query, [fact], model)

    assert hits == [{"fact_id": fact["id"], "cosine_raw": pytest.approx(0.8)}]


def test_saved_demo_response_is_a_labeled_ask_response():
    demo_path = Path(__file__).resolve().parents[1] / "eval" / "demo_response.json"
    response = json.loads(demo_path.read_text(encoding="utf-8"))

    assert response["fallback_used"] == "demo_data"
    assert response["llm_status"] == "demo"
    assert response["mode"] == "demo_data"
    assert response["answer_sentences"][0]["fact_ids"]
    assert response["fused_top8"]
