"""Citation, lexical, and local semantic checks for generated answer sentences."""
from __future__ import annotations

import json
import datetime as dt
import os
import re
from statistics import mean
import unicodedata
from decimal import Decimal, InvalidOperation

import numpy as np

from .facts import Fact
from .keyword import clean_name
from .vectors import embed_search_texts


_GSTIN = re.compile(r"\b\d{2}[A-Z0-9]{13}\b", re.IGNORECASE)
_ISO_DATE = re.compile(r"(?<!\d)(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)")
_DMY_DATE = re.compile(r"(?<!\d)(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?!\d)")
_NUMBER_WITH_UNIT = re.compile(
    r"(?<![a-z0-9])(?P<number>\d[\d,]*(?:\.\d+)?)"
    r"(?:\s*(?P<unit>day|d|month|mo|year|yr|hour|hr|minute|min|kg|g|inr|rupee|percent))?"
    r"(?![a-z0-9])",
    re.IGNORECASE,
)
_INLINE_FACT_ID = re.compile(r"\bF-[0-9a-f]{8}\b", re.IGNORECASE)
_COMPANY_START = re.compile(
    r"^(.+?)\s+(?:bought|asked about|has a tender for|is hiring for|viewed|has Udyam registration|has GSTIN)\b",
    re.IGNORECASE,
)
_PRODUCT_VALUE = re.compile(
    r"\b(?:bought|asked about|viewed|has a tender for|is hiring for)\s+(.+),\s+"
    r"(?:gst|order|udyam|tender|enquiry|web session|job post)\s+\d+\s+days ago\b",
    re.IGNORECASE,
)
_RELATED_PRODUCTS = re.compile(r"\brelated product claims\s+([^.;]+)", re.IGNORECASE)

GROUNDING_COSINE_BY_MODEL: dict[str, float] = {}


def normalize_for_comparison(text: str) -> str:
    """Normalize common name, number, unit, and date formatting differences."""
    value = unicodedata.normalize("NFKC", str(text)).casefold()

    def iso_date(match: re.Match) -> str:
        try:
            year, month, day = (int(part) for part in match.groups())
            dt.date(year, month, day)
            return f" date{year:04d}{month:02d}{day:02d} "
        except (ValueError, OverflowError):
            return match.group(0)

    def dmy_date(match: re.Match) -> str:
        try:
            day, month, year = (int(part) for part in match.groups())
            dt.date(year, month, day)
            return f" date{year:04d}{month:02d}{day:02d} "
        except (ValueError, OverflowError):
            return match.group(0)

    value = _ISO_DATE.sub(iso_date, value)
    value = _DMY_DATE.sub(dmy_date, value)
    value = re.sub(r"(?<=\d),(?=\d{3}(?:\D|$))", "", value)
    value = re.sub(r"(?<=\d)\s*%", " percent", value)
    value = re.sub(r"(?<=\d)\.(?=\d)", "zzdecimalzz", value)
    value = clean_name(value).replace("zzdecimalzz", ".")
    for units, canonical in (
        (r"days?", "day"),
        (r"months?", "month"),
        (r"years?", "year"),
        (r"hours?", "hour"),
        (r"minutes?", "minute"),
        (r"kilograms?", "kg"),
        (r"grams?", "g"),
        (r"rupees?", "inr"),
    ):
        value = re.sub(rf"\b(?:{units})\b", canonical, value)
    for units, canonical in (
        (r"days?|d", "day"),
        (r"months?|mos?", "month"),
        (r"years?|yrs?|y", "year"),
        (r"hours?|hrs?", "hour"),
        (r"minutes?|mins?", "minute"),
        (r"kilograms?|kg", "kg"),
        (r"grams?|g", "g"),
        (r"rupees?|inr", "inr"),
    ):
        value = re.sub(rf"\b(\d+(?:\.\d+)?)\s*(?:{units})\b", rf"\1 {canonical}", value)
    return re.sub(r"\s+", " ", value).strip()


def _contains(text: str, phrase: str) -> bool:
    normalized_text = normalize_for_comparison(text)
    normalized_phrase = normalize_for_comparison(phrase)
    if not normalized_phrase:
        return False
    return re.search(
        rf"(?<![a-z0-9]){re.escape(normalized_phrase)}(?![a-z0-9])",
        normalized_text,
    ) is not None


def _numeric_values(text: str) -> list[tuple[str, str | None]]:
    normalized = normalize_for_comparison(text)
    values = []
    for match in _NUMBER_WITH_UNIT.finditer(normalized):
        number = match.group("number").replace(",", "")
        unit = (match.group("unit") or "").casefold()
        unit = {
            "d": "day",
            "mo": "month",
            "yr": "year",
            "hr": "hour",
            "min": "minute",
            "rupee": "inr",
        }.get(unit, unit) or None
        try:
            number = format(Decimal(number).normalize(), "f")
        except InvalidOperation:
            continue
        values.append((number, unit))
    return values


def _dates(text: str) -> set[str]:
    return set(re.findall(r"\bdate(\d{8})\b", normalize_for_comparison(text)))


def _gstins(text: str) -> set[str]:
    return {match.upper() for match in _GSTIN.findall(unicodedata.normalize("NFKC", text))}


def contains_normalized(text: str, phrase: str) -> bool:
    """Check a marker term using the same normalization as grounding."""
    return _contains(text, phrase)


def _threshold(vector_model: str, overrides: dict[str, float] | None) -> float:
    value = (overrides or GROUNDING_COSINE_BY_MODEL).get(
        vector_model,
        float(os.environ.get("GROUNDING_COSINE", "0.75")),
    )
    if not 0 <= value <= 1:
        raise ValueError("Grounding cosine threshold must be between 0 and 1.")
    return value


def _split_sentences(answer: str) -> list[str]:
    answer = answer.strip()
    abbreviations = {"co", "corp", "dr", "inc", "ltd", "mr", "mrs", "ms", "no", "pvt"}
    parts = []
    start = 0
    for boundary in re.finditer(r"(?<=[.!?])\s+|\n+", answer):
        part = answer[start:boundary.start()].strip()
        previous_word = re.search(r"([A-Za-z]+)\.$", part)
        if previous_word and previous_word.group(1).casefold() in abbreviations:
            continue
        if part:
            parts.append(part)
        start = boundary.end()
    tail = answer[start:].strip()
    if tail:
        parts.append(tail)
    return parts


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
    cited_gstins = _gstins(cited_text)
    for gstin in _gstins(sentence):
        if gstin not in cited_gstins:
            return f"GSTIN is not in cited facts: {gstin}"
    cited_dates = _dates(cited_text)
    for date in _dates(sentence):
        if date not in cited_dates:
            return f"date is not in cited facts: {date}"
    cited_numbers = _numeric_values(cited_text)
    for number, unit in _numeric_values(sentence):
        if not any(
            cited_number == number and (unit is None or cited_unit == unit)
            for cited_number, cited_unit in cited_numbers
        ):
            suffix = f" {unit}" if unit else ""
            return f"number or unit is not in cited facts: {number}{suffix}"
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
    """Keep only structured, cited sentences whose vocabulary and embedding match facts."""
    confidence_by_id = {fact["id"].upper(): float(fact["confidence"]) for fact in facts}
    facts_by_id = {fact["id"].upper(): fact for fact in facts}
    companies, products = _vocabularies(facts)
    cosine_threshold = threshold if threshold is not None else _threshold(vector_model, threshold_overrides)
    if not 0 <= cosine_threshold <= 1:
        raise ValueError("Grounding cosine threshold must be between 0 and 1.")

    parse_error = None
    try:
        parsed = json.loads(answer)
    except (json.JSONDecodeError, TypeError):
        parsed = None
        parse_error = "invalid JSON response"

    if parse_error is None:
        if (
            not isinstance(parsed, dict)
            or set(parsed) != {"sentences"}
            or not isinstance(parsed["sentences"], list)
            or not 1 <= len(parsed["sentences"]) <= 3
        ):
            parse_error = "invalid JSON response shape"
            parsed_sentences = []
        else:
            parsed_sentences = parsed["sentences"]
            if any(
                not isinstance(entry, dict)
                or set(entry) != {"text", "fact_ids"}
                or not isinstance(entry["text"], str)
                or not entry["text"].strip()
                or not isinstance(entry["fact_ids"], list)
                or any(not isinstance(fact_id, str) for fact_id in entry["fact_ids"])
                for entry in parsed_sentences
            ):
                parse_error = "invalid JSON response shape"
                parsed_sentences = []
    else:
        parsed_sentences = []

    if parse_error:
        parsed_sentences = [{"text": answer.strip(), "fact_ids": []}]

    sentences = []
    pending = []
    for entry in parsed_sentences:
        text = entry["text"].strip()
        cited_ids = list(dict.fromkeys(fact_id.upper() for fact_id in entry["fact_ids"]))
        fact_ids = list(dict.fromkeys(
            facts_by_id[fact_id]["id"] if fact_id in facts_by_id else fact_id
            for fact_id in cited_ids
        ))
        item = {"text": text, "fact_ids": fact_ids, "kept": False, "reason": "", "cosine": None}
        if parse_error:
            item["reason"] = parse_error
        elif len(_split_sentences(text)) != 1:
            item["reason"] = "expected one sentence per JSON item"
        elif _INLINE_FACT_ID.search(text):
            item["reason"] = "fact IDs must be in fact_ids"
        elif not fact_ids:
            item["reason"] = "no citation"
        elif any(fact_id.upper() not in facts_by_id for fact_id in fact_ids):
            item["reason"] = "cites a fact that was not provided"
        else:
            cited_text = " ".join(facts_by_id[fact_id.upper()]["text"] for fact_id in fact_ids)
            failure = _lexical_failure(text, cited_text, companies, products)
            if failure:
                item["reason"] = failure
            else:
                pending.append((item, text, fact_ids))
        sentences.append(item)

    if pending:
        query_texts = list(dict.fromkeys(sentence for _, sentence, _ in pending))
        document_texts = list(dict.fromkeys(
            facts_by_id[fact_id.upper()]["text"]
            for _, _, fact_ids in pending
            for fact_id in fact_ids
        ))
        query_embeddings, document_embeddings = embed_search_texts(
            query_texts,
            document_texts,
            vector_model,
        )
        for item, sentence, fact_ids in pending:
            sentence_vector = query_embeddings[sentence]
            cited_vectors = [
                document_embeddings[facts_by_id[fact_id.upper()]["text"]]
                for fact_id in fact_ids
            ]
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
        "direct_facts": facts[:8] if not kept else [],
        "groundedness": groundedness,
        "faithfulness": faithfulness,
        "assurance": assurance,
    }
