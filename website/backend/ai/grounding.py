"""Citation, lexical, and local semantic checks for generated answer sentences."""
from __future__ import annotations

import os
import re
from statistics import mean

import numpy as np

from .facts import Fact
from .vectors import embed_texts


_CITATION = re.compile(r"\[(F-[0-9a-f]{8})\]", re.IGNORECASE)
_NUMBER = re.compile(
    r"(?<![A-Za-z0-9])(?:\d{2}[A-Z0-9]{13}|\d{6}|\d+(?:[.,]\d+)?)(?![A-Za-z0-9])",
    re.IGNORECASE,
)
_COMPANY_START = re.compile(
    r"^(.+?)\s+(?:bought|asked about|has a tender for|is hiring for|viewed|has Udyam registration|has GSTIN)\b",
    re.IGNORECASE,
)
_PRODUCT_VALUE = re.compile(
    r"\b(?:bought|asked about|viewed)\s+(.+),\s+"
    r"(?:gst|order|udyam|tender|enquiry|web session|job post)\s+\d+\s+days ago\b",
    re.IGNORECASE,
)
_RELATED_PRODUCTS = re.compile(r"\brelated product claims\s+([^.;]+)", re.IGNORECASE)

GROUNDING_COSINE_BY_MODEL: dict[str, float] = {}


def _threshold(vector_model: str, overrides: dict[str, float] | None) -> float:
    value = (overrides or GROUNDING_COSINE_BY_MODEL).get(
        vector_model,
        float(os.environ.get("GROUNDING_COSINE", "0.75")),
    )
    if not 0 <= value <= 1:
        raise ValueError("Grounding cosine threshold must be between 0 and 1.")
    return value


def _split_sentences(answer: str) -> list[str]:
    return [part.strip() for part in re.split(r"(?<=[.!?])\s+|\n+", answer.strip()) if part.strip()]


def _contains(text: str, phrase: str) -> bool:
    escaped = re.escape(phrase.strip())
    return bool(escaped) and re.search(rf"(?<!\w){escaped}(?!\w)", text, re.IGNORECASE) is not None


def _vocabularies(facts: list[Fact]) -> tuple[list[str], list[str]]:
    companies = set()
    products = set()
    for fact in facts:
        text = fact["text"]
        company = _COMPANY_START.search(text)
        if company:
            companies.add(company.group(1).strip())
        for match in _PRODUCT_VALUE.finditer(text):
            products.add(match.group(1).strip())
        for match in _RELATED_PRODUCTS.finditer(text):
            products.add(match.group(1).strip())
    return sorted(companies, key=len, reverse=True), sorted(products, key=len, reverse=True)


def _lexical_failure(
    sentence: str,
    cited_text: str,
    companies: list[str],
    products: list[str],
) -> str | None:
    for number in _NUMBER.findall(sentence):
        if not _contains(cited_text, number):
            return f"number is not in cited facts: {number}"
    for product in products:
        if _contains(sentence, product) and not _contains(cited_text, product):
            return f"product term is not in cited facts: {product}"
    for company in companies:
        if _contains(sentence, company) and not _contains(cited_text, company):
            return f"company name is not in cited facts: {company}"
    return None


def ground_answer(
    answer: str,
    facts: list[Fact],
    vector_model: str,
    threshold: float | None = None,
    threshold_overrides: dict[str, float] | None = None,
) -> dict:
    """Keep only cited sentences whose vocabulary and embedding match provided facts."""
    confidence_by_id = {fact["id"].upper(): float(fact["confidence"]) for fact in facts}
    facts_by_id = {fact["id"].upper(): fact for fact in facts}
    companies, products = _vocabularies(facts)
    cosine_threshold = threshold if threshold is not None else _threshold(vector_model, threshold_overrides)
    if not 0 <= cosine_threshold <= 1:
        raise ValueError("Grounding cosine threshold must be between 0 and 1.")

    sentences = []
    pending = []
    for text in _split_sentences(answer):
        cited_ids = list(dict.fromkeys(match.upper() for match in _CITATION.findall(text)))
        fact_ids = list(dict.fromkeys(
            facts_by_id[fact_id]["id"] if fact_id in facts_by_id else fact_id
            for fact_id in cited_ids
        ))
        sentence = _CITATION.sub("", text).strip()
        item = {"text": text, "fact_ids": fact_ids, "kept": False, "reason": "", "cosine": None}
        if not fact_ids:
            item["reason"] = "no citation"
        elif any(fact_id.upper() not in facts_by_id for fact_id in fact_ids):
            item["reason"] = "cites a fact that was not provided"
        else:
            cited_text = " ".join(facts_by_id[fact_id.upper()]["text"] for fact_id in fact_ids)
            failure = _lexical_failure(sentence, cited_text, companies, products)
            if failure:
                item["reason"] = failure
            else:
                pending.append((item, sentence, fact_ids))
        sentences.append(item)

    if pending:
        semantic_texts = list(dict.fromkeys(
            [sentence for _, sentence, _ in pending]
            + [facts_by_id[fact_id.upper()]["text"] for _, _, fact_ids in pending for fact_id in fact_ids]
        ))
        embeddings = embed_texts(semantic_texts, vector_model)
        for item, sentence, fact_ids in pending:
            sentence_vector = embeddings[sentence]
            cited_vectors = [embeddings[facts_by_id[fact_id.upper()]["text"]] for fact_id in fact_ids]
            if any(vector.shape != sentence_vector.shape for vector in cited_vectors):
                raise ValueError("Grounding embeddings have inconsistent dimensions.")
            cosine = max(float(np.dot(sentence_vector, vector)) for vector in cited_vectors)
            item["cosine"] = cosine
            if cosine >= cosine_threshold:
                item["kept"] = True
                item["reason"] = "grounded"
            else:
                item["reason"] = f"semantic similarity below {cosine_threshold:.2f}"

    written = len(sentences)
    kept = [sentence for sentence in sentences if sentence["kept"]]
    groundedness = len(kept) / written if written else 0.0
    faithfulness = mean(sentence["cosine"] for sentence in kept) if kept else 0.0
    cited_ids = {
        fact_id
        for sentence in kept
        for fact_id in sentence["fact_ids"]
    }
    cited_confidence = mean(confidence_by_id[fact_id.upper()] for fact_id in cited_ids) if cited_ids else 0.0
    assurance = groundedness * cited_confidence
    return {
        "answer_sentences": sentences,
        "final_answer": " ".join(sentence["text"] for sentence in kept),
        "groundedness": groundedness,
        "faithfulness": faithfulness,
        "assurance": assurance,
    }
