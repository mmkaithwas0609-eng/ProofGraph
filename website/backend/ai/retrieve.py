"""Hybrid BM25 and cosine-similarity retrieval."""
from __future__ import annotations

import os

from .facts import Fact, get_facts
from .keyword import search_keyword
from .vectors import DEFAULT_VECTOR_MODEL, OllamaUnavailable, search_vectors


DEFAULT_ALPHA = 0.3


def min_max_scale(scores: list[float]) -> list[float]:
    if not scores:
        return []
    low, high = min(scores), max(scores)
    if high == low:
        return [0.0] * len(scores)
    return [(score - low) / (high - low) for score in scores]


def fuse_scores(cosine_hat: float, bm25_hat: float, alpha: float = DEFAULT_ALPHA) -> float:
    if not 0 <= alpha <= 1:
        raise ValueError("alpha must be between 0 and 1.")
    return alpha * cosine_hat + (1 - alpha) * bm25_hat


def keyword_only(query: str, vector_model: str, k: int, facts: list[Fact]) -> dict:
    keyword_raw = search_keyword(query, facts, k=50)
    keyword_scaled = min_max_scale([hit["bm25_raw"] for hit in keyword_raw])
    keyword_hits = [
        {**hit, "bm25_scaled": scaled}
        for hit, scaled in zip(keyword_raw, keyword_scaled)
    ]
    fused = [
        {
            "fact_id": hit["fact_id"],
            "bm25_raw": hit["bm25_raw"],
            "bm25_scaled": hit["bm25_scaled"],
            "cosine_raw": None,
            "cosine_scaled": None,
            "fused_raw": hit["bm25_scaled"],
            "fused_scaled": hit["bm25_scaled"],
            "matched_terms": hit["matched_terms"],
        }
        for hit in keyword_hits[:max(0, k)]
    ]
    return {
        "mode": "keyword_only",
        "vector_model": vector_model,
        "keyword_hits": keyword_hits,
        "vector_hits": [],
        "fused_top8": fused,
    }


def hybrid(
    query: str,
    vector_model: str | None = None,
    k: int = 8,
    alpha: float = DEFAULT_ALPHA,
    facts: list[Fact] | None = None,
) -> dict:
    if not 0 <= alpha <= 1:
        raise ValueError("alpha must be between 0 and 1.")
    facts = facts if facts is not None else get_facts()
    model = vector_model or os.environ.get("DEFAULT_VECTOR_MODEL", DEFAULT_VECTOR_MODEL)
    keyword_raw = search_keyword(query, facts, k=50)
    keyword_by_id = {hit["fact_id"]: hit for hit in keyword_raw}
    try:
        vector_raw = search_vectors(query, facts, model, k=50)
    except OllamaUnavailable:
        return keyword_only(query, model, k, facts)

    vector_by_id = {hit["fact_id"]: hit for hit in vector_raw}
    union = sorted(set(keyword_by_id) | set(vector_by_id))
    bm25_values = [keyword_by_id.get(fact_id, {}).get("bm25_raw", 0.0) for fact_id in union]
    cosine_values = [vector_by_id.get(fact_id, {}).get("cosine_raw", 0.0) for fact_id in union]
    bm25_scaled = dict(zip(union, min_max_scale(bm25_values)))
    cosine_scaled = dict(zip(union, min_max_scale(cosine_values)))

    keyword_hits = [
        {**hit, "bm25_scaled": bm25_scaled[hit["fact_id"]]}
        for hit in keyword_raw
    ]
    vector_hits = [
        {**hit, "cosine_scaled": cosine_scaled[hit["fact_id"]]}
        for hit in vector_raw
    ]
    fused = []
    for fact_id in union:
        bm25_raw = keyword_by_id.get(fact_id, {}).get("bm25_raw", 0.0)
        cosine_raw = vector_by_id.get(fact_id, {}).get("cosine_raw", 0.0)
        score = fuse_scores(cosine_scaled[fact_id], bm25_scaled[fact_id], alpha)
        fused.append(
            {
                "fact_id": fact_id,
                "bm25_raw": bm25_raw,
                "bm25_scaled": bm25_scaled[fact_id],
                "cosine_raw": cosine_raw,
                "cosine_scaled": cosine_scaled[fact_id],
                "fused_raw": score,
                "fused_scaled": score,
                "matched_terms": keyword_by_id.get(fact_id, {}).get("matched_terms", []),
            }
        )
    fused.sort(key=lambda hit: (-hit["fused_raw"], hit["fact_id"]))
    return {
        "mode": "hybrid",
        "vector_model": model,
        "alpha": alpha,
        "keyword_hits": keyword_hits,
        "vector_hits": vector_hits,
        "fused_top8": fused[:max(0, k)],
    }
