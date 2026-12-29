"""Evaluate retrieval and grounded-answer quality against reviewed questions."""
from __future__ import annotations

import argparse
import json
import logging
import statistics
import time
from pathlib import Path
from typing import TYPE_CHECKING

from ai.facts import get_facts
from ai.grounding import contains_normalized, ground_answer
from ai.llm import DEFAULT_LLM, SYSTEM_PROMPT, build_user_prompt, chat
from ai.keyword import expand_query
from ai.retrieve import hybrid, keyword_only
from ai.vectors import DEFAULT_VECTOR_MODEL, OllamaUnavailable, embed_search_texts

from .make_questions import QUESTIONS_PATH

LOGGER = logging.getLogger(__name__)

if TYPE_CHECKING:
    from db import Store


def answer_is_correct(question: dict, answer_sentences: list[dict]) -> bool:
    kept = [sentence for sentence in answer_sentences if sentence.get("kept")]
    cited_ids = {fact_id.upper() for sentence in kept for fact_id in sentence.get("fact_ids", [])}
    answer_text = " ".join(sentence.get("text", "") for sentence in kept)
    return (
        bool(cited_ids.intersection(fact_id.upper() for fact_id in question["gold_fact_ids"]))
        and all(contains_normalized(answer_text, term) for term in question["expected_terms"])
    )


def evaluate(
    vector_model: str = DEFAULT_VECTOR_MODEL,
    llm: str = DEFAULT_LLM,
    *,
    retrieval_results: list[dict] | None = None,
    hit_at_8: float | None = None,
    store: Store | None = None,
    questions_path: Path = QUESTIONS_PATH,
) -> dict:
    questions = json.loads(questions_path.read_text(encoding="utf-8"))
    if not questions:
        raise ValueError("Evaluation requires at least one question.")
    if retrieval_results is not None and len(retrieval_results) != len(questions):
        raise ValueError("Prepared retrieval results must match the evaluation question count.")
    facts = get_facts(store) if store is not None else get_facts()
    facts_by_id = {fact["id"]: fact for fact in facts}
    missing_fact_ids = sorted({
        fact_id
        for question in questions
        for fact_id in question["gold_fact_ids"]
        if fact_id not in facts_by_id
    })
    if missing_fact_ids:
        raise ValueError(f"Evaluation questions reference unknown facts: {', '.join(missing_fact_ids)}")
    for question in questions:
        gold_text = " ".join(facts_by_id[fact_id]["text"] for fact_id in question["gold_fact_ids"])
        missing_terms = [
            term for term in question["expected_terms"]
            if not contains_normalized(gold_text, term)
        ]
        if missing_terms:
            raise ValueError(
                f"Question {question['id']} expected terms are not in its gold facts: "
                + ", ".join(missing_terms)
            )
    per_question_seconds = [0.0] * len(questions)
    evaluation_errors: list[dict] = []
    results_by_question: list[dict] = []

    if retrieval_results is None:
        query_texts = list(dict.fromkeys(
            text
            for question in questions
            for text in (question["question"], expand_query(question["question"]))
        ))
        vector_error = None
        started = time.perf_counter()
        try:
            embed_search_texts(
                query_texts,
                [fact["text"] for fact in facts],
                vector_model,
            )
        except OllamaUnavailable as error:
            vector_error = str(error)
            LOGGER.warning("Vector preparation failed; evaluating keyword-only retrieval: %s", error)
            evaluation_errors.append({"stage": "retrieval", "message": vector_error})
        prep_time = time.perf_counter() - started
        prep_share = prep_time / len(questions)
        for index, question in enumerate(questions):
            started = time.perf_counter()
            if vector_error:
                results = keyword_only(question["question"], vector_model, 8, facts)
            else:
                results = hybrid(question["question"], vector_model, facts=facts)
            results_by_question.append(results)
            per_question_seconds[index] += time.perf_counter() - started + prep_share
    else:
        results_by_question = retrieval_results

    hit_count = sum(
        any(hit["fact_id"] in question["gold_fact_ids"] for hit in result["fused_top8"][:8])
        for question, result in zip(questions, results_by_question)
    )
    answers: list[str | None] = [None] * len(questions)
    chat_attempted = 0
    for index, (question, result) in enumerate(zip(questions, results_by_question)):
        started = time.perf_counter()
        try:
            user_prompt = build_user_prompt(question["question"], result["fused_top8"][:8], facts_by_id)
            chat_attempted += 1
            answers[index] = chat(llm, SYSTEM_PROMPT, user_prompt)
        except OllamaUnavailable as error:
            evaluation_errors.append({"question_id": question["id"], "stage": "chat", "message": str(error)})
            LOGGER.warning("Ollama chat failed during evaluation at %s: %s", question["id"], error)
        finally:
            per_question_seconds[index] += time.perf_counter() - started

    grounding_results: list[dict | None] = [None] * len(questions)
    for index, (answer, result) in enumerate(zip(answers, results_by_question)):
        if answer is None:
            continue
        started = time.perf_counter()
        try:
            grounding_results[index] = ground_answer(
                answer,
                [facts_by_id[hit["fact_id"]] for hit in result["fused_top8"][:8]],
                vector_model,
            )
        except OllamaUnavailable as error:
            evaluation_errors.append({"question_id": questions[index]["id"], "stage": "grounding", "message": str(error)})
            LOGGER.warning("Ollama grounding failed during evaluation at %s: %s", questions[index]["id"], error)
        finally:
            per_question_seconds[index] += time.perf_counter() - started

    completed = sum(result is not None for result in grounding_results)
    correct_count = 0
    direct_record_fallbacks = 0
    groundedness_values = []
    faithfulness_values = []
    for question, grounding in zip(questions, grounding_results):
        if grounding is None:
            direct_record_fallbacks += 1
            continue
        groundedness_values.append(grounding["groundedness"])
        faithfulness_values.append(grounding["faithfulness"])
        if not any(sentence["kept"] for sentence in grounding["answer_sentences"]):
            direct_record_fallbacks += 1
        if answer_is_correct(question, grounding["answer_sentences"]):
            correct_count += 1

    complete = completed == len(questions) and not evaluation_errors
    return {
        "vector_model": vector_model,
        "llm": llm,
        "questions": len(questions),
        "processed": len(results_by_question),
        "completed": completed,
        "chat_attempted": chat_attempted,
        "complete": complete,
        "hit@8": hit_at_8 if hit_at_8 is not None else hit_count / len(questions),
        "groundedness": statistics.mean(groundedness_values) if complete else None,
        "faithfulness": statistics.mean(faithfulness_values) if complete else None,
        "answer_accuracy": f"{correct_count} of {len(questions)}",
        "answer_accuracy_count": correct_count,
        "direct_record_fallbacks": direct_record_fallbacks,
        "median_seconds": statistics.median(per_question_seconds) if per_question_seconds else 0.0,
        "ollama_offline": bool(evaluation_errors),
        "errors": evaluation_errors,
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
