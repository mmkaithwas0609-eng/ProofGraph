"""Local, evidence-grounded hybrid retrieval endpoint."""
from __future__ import annotations

import json
import os

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from ai.benchmark import RESULTS_DIR, get_run_status, start_background_run
from ai.facts import get_facts
from ai.grounding import ground_answer
from ai.llm import DEFAULT_LLM, SYSTEM_PROMPT, build_user_prompt, chat_with_fallback
from ai.retrieve import hybrid, keyword_only
from ai.vectors import DEFAULT_VECTOR_MODEL, OllamaUnavailable, precompute_running
from api.deps import get_store
from db import Store, on_vercel


router = APIRouter()


class AskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    vector_model: str | None = None
    llm: str | None = None


def _add_fact_text(hit: dict, facts_by_id: dict[str, dict]) -> dict:
    fact = facts_by_id[hit["fact_id"]]
    return {
        **hit,
        "text": fact["text"],
        "confidence": fact["confidence"],
        "state": fact["state"],
        **({"source_url": fact["source_url"]} if fact.get("source_url") else {}),
    }


def _keyword_fallback(result: dict) -> dict:
    keyword_hits = result["keyword_hits"]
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
        for hit in keyword_hits[:8]
    ]
    return {
        "mode": "keyword_only",
        "keyword_hits": keyword_hits,
        "vector_hits": [],
        "fused_top8": fused,
    }


def _fallback_answer(fused: list[dict], facts_by_id: dict[str, dict], offline: bool = False) -> str:
    citations = "\n".join(
        f"[{hit['fact_id']}] {facts_by_id[hit['fact_id']]['text']}"
        for hit in fused
    )
    prefix = "I can't answer this from the records."
    if offline and citations:   # the model never saw the question, so it cannot say there is no answer
        prefix = "No language model is running, so these are the closest records, word for word."
    return f"{prefix}\n{citations}" if citations else prefix


@router.post("/api/v1/ask")
def ask(body: AskRequest, store: Store = Depends(get_store)) -> dict:
    import time

    started = time.perf_counter()
    facts = get_facts(store)
    facts_by_id = {fact["id"]: fact for fact in facts}
    vector_model = body.vector_model or os.environ.get("DEFAULT_VECTOR_MODEL", DEFAULT_VECTOR_MODEL)
    llm_model = body.llm or os.environ.get("DEFAULT_LLM", DEFAULT_LLM)
    if getattr(store, "is_real", False) and precompute_running():
        # The first start embeds thousands of real facts in the background; keywords answer until then.
        result = keyword_only(body.question, vector_model, 8, facts)
    else:
        result = hybrid(
            body.question,
            vector_model,
            facts=facts,
        )
    prompt_facts = result["fused_top8"][:8]
    user_prompt = build_user_prompt(body.question, prompt_facts, facts_by_id)
    outcome = chat_with_fallback(llm_model, SYSTEM_PROMPT, user_prompt)
    fallback_used = outcome.fallback_used
    if outcome.text is None:
        result = _keyword_fallback(result)
        prompt_facts = result["fused_top8"]
        answer_sentences = []
        direct_facts = [_add_fact_text(hit, facts_by_id) for hit in prompt_facts[:8]]
        final_answer = _fallback_answer(prompt_facts, facts_by_id, offline=True)
        groundedness = faithfulness = assurance = 0.0
        llm_status = "offline"
    else:
        llm_model = outcome.model or llm_model
        try:
            grounded = ground_answer(
                outcome.text,
                [facts_by_id[hit["fact_id"]] for hit in prompt_facts],
                vector_model,
            )
        except OllamaUnavailable:
            result = _keyword_fallback(result)
            prompt_facts = result["fused_top8"]
            answer_sentences = []
            direct_facts = [_add_fact_text(hit, facts_by_id) for hit in prompt_facts[:8]]
            final_answer = _fallback_answer(prompt_facts, facts_by_id, offline=True)
            groundedness = faithfulness = assurance = 0.0
            llm_status = "offline"
            fallback_used = "keyword_only"
        else:
            final_answer = grounded["final_answer"] or _fallback_answer(prompt_facts, facts_by_id)
            answer_sentences = grounded["answer_sentences"]
            direct_facts = (
                [_add_fact_text(hit, facts_by_id) for hit in prompt_facts[:8]]
                if not any(sentence["kept"] for sentence in answer_sentences)
                else []
            )
            groundedness = grounded["groundedness"]
            faithfulness = grounded["faithfulness"]
            assurance = grounded["assurance"]
            llm_status = "online"

    return {
        "question": body.question,
        "keyword_hits": [_add_fact_text(hit, facts_by_id) for hit in result["keyword_hits"]],
        "vector_hits": [_add_fact_text(hit, facts_by_id) for hit in result["vector_hits"]],
        "fused_top8": [_add_fact_text(hit, facts_by_id) for hit in result["fused_top8"]],
        "answer_sentences": answer_sentences,
        "direct_facts": direct_facts,
        "final_answer": final_answer,
        "groundedness": groundedness,
        "faithfulness": faithfulness,
        "assurance": assurance,
        "seconds": time.perf_counter() - started,
        "vector_model": vector_model,
        "llm": llm_model,
        "llm_status": llm_status,
        "fallback_used": fallback_used,
        "mode": result["mode"],
    }


@router.get("/api/v1/models/benchmark")
def read_model_benchmarks() -> dict:
    machines = {}
    if RESULTS_DIR.exists():
        for result_path in sorted(RESULTS_DIR.glob("*.json")):
            report = json.loads(result_path.read_text(encoding="utf-8"))
            machines[report.get("machine_name", result_path.stem)] = report
    return {"machines": machines, "current_run": get_run_status()}


@router.post("/api/v1/models/benchmark", status_code=status.HTTP_202_ACCEPTED)
def start_model_benchmark() -> dict:
    if on_vercel():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The hosted site has no Ollama. Run the benchmark on a laptop.")
    if not start_background_run():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A model benchmark is already running.")
    return get_run_status()
