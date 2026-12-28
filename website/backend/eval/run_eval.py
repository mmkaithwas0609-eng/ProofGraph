"""Evaluate retrieval and grounded-answer quality against reviewed questions."""
from __future__ import annotations

import argparse
import json
import statistics
import time
from typing import TYPE_CHECKING
from ai.facts import get_facts
from ai.grounding import ground_answer
from ai.llm import DEFAULT_LLM, SYSTEM_PROMPT, build_user_prompt, chat
from ai.retrieve import hybrid
from ai.vectors import DEFAULT_VECTOR_MODEL, OllamaUnavailable

from .make_questions import QUESTIONS_PATH

if TYPE_CHECKING:
    from db import Store


def answer_is_correct(question: dict, answer_sentences: list[dict]) -> bool:
    kept = [sentence for sentence in answer_sentences if sentence.get("kept")]
    cited_ids = {fact_id for sentence in kept for fact_id in sentence.get("fact_ids", [])}
    answer_text = " ".join(sentence.get("text", "") for sentence in kept).casefold()
    return (
        bool(cited_ids.intersection(question["gold_fact_ids"]))
        and all(term.casefold() in answer_text for term in question["expected_terms"])
    )


def evaluate(
    vector_model: str = DEFAULT_VECTOR_MODEL,
    llm: str = DEFAULT_LLM,
    *,
    retrieval_results: list[dict] | None = None,
    hit_at_8: float | None = None,
    store: Store | None = None,
) -> dict:
    questions = json.loads(QUESTIONS_PATH.read_text(encoding="utf-8"))
    if len(questions) != 30:
        raise ValueError(f"Expected 30 evaluation questions, found {len(questions)}.")
    if retrieval_results is not None and len(retrieval_results) != len(questions):
        raise ValueError("Prepared retrieval results must match the evaluation question count.")
    facts = get_facts(store) if store is not None else get_facts()
    facts_by_id = {fact["id"]: fact for fact in facts}
    completed = 0
    hit_count = 0
    correct_count = 0
    groundedness_values = []
    faithfulness_values = []
    timings = []
    offline = False

    for index, question in enumerate(questions):
        started = time.perf_counter()
        try:
            results = (
                retrieval_results[index]
                if retrieval_results is not None
                else hybrid(question["question"], vector_model, facts=facts)
            )
            top = results["fused_top8"][:8]
            if hit_at_8 is None and any(hit["fact_id"] in question["gold_fact_ids"] for hit in top):
                hit_count += 1
            user_prompt = build_user_prompt(question["question"], top, facts_by_id)
            answer = chat(llm, SYSTEM_PROMPT, user_prompt)
            grounding = ground_answer(
                answer,
                [facts_by_id[hit["fact_id"]] for hit in top],
                vector_model,
            )
        except OllamaUnavailable:
            offline = True
            timings.append(time.perf_counter() - started)
            groundedness_values.append(0.0)
            faithfulness_values.append(0.0)
            completed += 1
            break
        timings.append(time.perf_counter() - started)
        completed += 1
        groundedness_values.append(grounding["groundedness"])
        faithfulness_values.append(grounding["faithfulness"])
        if answer_is_correct(question, grounding["answer_sentences"]):
            correct_count += 1

    remaining = len(questions) - completed
    groundedness_values.extend([0.0] * remaining)
    faithfulness_values.extend([0.0] * remaining)
    return {
        "vector_model": vector_model,
        "llm": llm,
        "questions": len(questions),
        "completed": completed,
        "hit@8": hit_at_8 if hit_at_8 is not None else hit_count / len(questions),
        "groundedness": statistics.mean(groundedness_values),
        "faithfulness": statistics.mean(faithfulness_values),
        "answer_accuracy": f"{correct_count} of {len(questions)}",
        "answer_accuracy_count": correct_count,
        "median_seconds": statistics.median(timings) if timings else 0.0,
        "ollama_offline": offline,
    }


def run_eval(vector_model: str = DEFAULT_VECTOR_MODEL, llm: str = DEFAULT_LLM) -> dict:
    return evaluate(vector_model, llm)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vector-model", default=DEFAULT_VECTOR_MODEL)
    parser.add_argument("--llm", default=DEFAULT_LLM)
    args = parser.parse_args()
    print(json.dumps(evaluate(args.vector_model, args.llm), indent=2))


if __name__ == "__main__":
    main()
