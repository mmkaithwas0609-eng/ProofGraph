from types import SimpleNamespace

from api import routes_ask


def test_ask_and_benchmark_routes_are_registered(small_client, monkeypatch):
    fact = {
        "id": "F-1234abcd",
        "text": "Sahyadri Flight Systems bought flight controllers in Pune.",
        "account_id": "A-1",
        "claim_type": "order",
        "confidence": 0.9,
        "state": "Confirmed",
    }
    hit = {
        "fact_id": fact["id"],
        "bm25_raw": 1.0,
        "bm25_scaled": 1.0,
        "matched_terms": ["flight", "controllers"],
    }
    monkeypatch.setattr(routes_ask, "get_facts", lambda _store: [fact])
    monkeypatch.setattr(
        routes_ask,
        "hybrid",
        lambda *args, **kwargs: {
            "mode": "keyword_only",
            "keyword_hits": [hit],
            "vector_hits": [],
            "fused_top8": [{
                **hit,
                "cosine_raw": None,
                "cosine_scaled": None,
                "fused_raw": 1.0,
                "fused_scaled": 1.0,
            }],
        },
    )
    monkeypatch.setattr(
        routes_ask,
        "chat_with_fallback",
        lambda *args: SimpleNamespace(text=None, model=None, fallback_used="keyword_only"),
    )

    ask_response = small_client.post("/api/v1/ask", json={"question": "Who bought flight controllers?"})
    assert ask_response.status_code == 200
    ask_body = ask_response.json()
    assert ask_body["mode"] == "keyword_only"
    assert ask_body["fused_top8"][0]["text"] == fact["text"]
    assert ask_body["fused_top8"][0]["state"] == "Confirmed"

    benchmark_response = small_client.get("/api/v1/models/benchmark")
    assert benchmark_response.status_code == 200
    assert set(benchmark_response.json()) == {"machines", "current_run"}
