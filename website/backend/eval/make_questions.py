"""Generate reviewable evaluation questions from the configured real facts."""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from ai.facts import Fact, get_facts


EVAL_DIR = Path(__file__).resolve().parent
QUESTIONS_PATH = EVAL_DIR / "questions.json"
_COMPANY = re.compile(
    r"^(.+?)\s+(?:bought|asked about|has a tender for|is hiring for|viewed|has(?: Udyam registration| GSTIN)?)\b",
    re.IGNORECASE,
)
_PURCHASE = re.compile(
    r"\bbought\s+(.+?),\s+order\s+\d+\s+days ago\b",
    re.IGNORECASE,
)
_VALUE = re.compile(
    r"\b(?:bought|asked about|has a tender for|is hiring for|viewed|has Udyam registration|has GSTIN|has)\s+"
    r"(.+?),\s+(?:gst|order|udyam|tender|enquiry|web session|job post)\s+\d+\s+days ago\b",
    re.IGNORECASE,
)
_GSTIN = re.compile(r"\b\d{2}[A-Z0-9]{13}\b", re.IGNORECASE)
_PIN = re.compile(r"\bPIN\s+(\d{6})\b", re.IGNORECASE)
_CITY_PIN = re.compile(r";\s*(?:locations\s+)?([^;,]+),\s*PIN\s+(\d{6})", re.IGNORECASE)

Candidate = tuple[str, str, list[str], list[str]]


def _company(fact: Fact) -> str:
    match = _COMPANY.search(fact["text"])
    return match.group(1).strip() if match else ""


def _value(fact: Fact) -> str:
    match = _VALUE.search(fact["text"])
    return match.group(1).strip() if match else ""


def _add(out: list[dict], candidate: Candidate) -> None:
    question, question_type, fact_ids, expected_terms = candidate
    expected_terms = list(dict.fromkeys(term for term in expected_terms if term))
    fact_ids = list(dict.fromkeys(fact_ids))
    if not question or not fact_ids or not expected_terms:
        return
    if any(item["question"] == question for item in out):
        return
    out.append(
        {
            "id": f"Q-{len(out) + 1:03d}",
            "question": question,
            "type": question_type,
            "gold_fact_ids": fact_ids,
            "expected_terms": expected_terms,
        }
    )


def _extend(out: list[dict], candidates: list[Candidate], count: int, limit: int) -> None:
    added = 0
    for candidate in candidates:
        if len(out) >= limit or added >= count:
            break
        previous_count = len(out)
        _add(out, candidate)
        added += len(out) - previous_count


def _typo(product: str) -> str:
    if re.search(r"flight", product, re.IGNORECASE):
        return re.sub(r"flight", "fligt", product, count=1, flags=re.IGNORECASE)
    return re.sub(r"(?<=\w)\w(?=\w)", "", product, count=1)


def make_questions(facts: list[Fact] | None = None, limit: int = 30) -> list[dict]:
    facts = facts if facts is not None else get_facts()
    if limit <= 0:
        return []

    confirmed_purchases = sorted(
        (
            fact for fact in facts
            if fact["claim_type"].lower() in {"product purchased", "bought"}
            and fact["state"] == "Confirmed"
        ),
        key=lambda fact: fact["id"],
    )
    purchase_candidates: list[Candidate] = []
    flight_controller_fact: tuple[Fact, str, str] | None = None
    for fact in confirmed_purchases:
        product_match = _PURCHASE.search(fact["text"])
        company = _company(fact)
        if not product_match or not company:
            continue
        product = product_match.group(1).strip()
        for city_match in _CITY_PIN.finditer(fact["text"]):
            city = city_match.group(1).strip()
            purchase_candidates.append(
                (f"Who bought {product} in {city}?", "purchase_city", [fact["id"]], [company, product])
            )
            if flight_controller_fact is None and "flight controller" in product.casefold():
                flight_controller_fact = (fact, product, city)

    gstin_candidates: list[Candidate] = []
    for fact in sorted(facts, key=lambda item: item["id"]):
        if fact["claim_type"].lower() != "gstin" or fact["state"] != "Confirmed":
            continue
        company = _company(fact)
        gstin = _GSTIN.search(fact["text"])
        if company and gstin:
            gstin_candidates.append(
                (f"What is the GSTIN of {company}?", "gstin", [fact["id"]], [company, gstin.group(0)])
            )

    pin_accounts: dict[str, set[str]] = {}
    for fact in facts:
        company = _company(fact)
        if fact["state"] != "Confirmed" or not company:
            continue
        for pin in set(_PIN.findall(fact["text"])):
            if pin[0] not in "12345678":
                continue
            pin_accounts.setdefault(pin, set()).add(fact["account_id"])
    pin_candidates: list[Candidate] = []
    for pin, account_ids in sorted(pin_accounts.items()):
        if len(account_ids) != 1:
            continue
        account_id = next(iter(account_ids))
        account_facts = [
            fact for fact in facts
            if fact["account_id"] == account_id and pin in _PIN.findall(fact["text"])
        ]
        if not account_facts:
            continue
        company = _company(account_facts[0])
        pin_candidates.append(
            (
                f"Which account is registered at PIN {pin}?",
                "pin",
                [fact["id"] for fact in account_facts],
                [company, pin],
            )
        )

    stale_candidates: list[Candidate] = []
    for fact in sorted(facts, key=lambda item: item["id"]):
        if fact["state"] != "Stale":
            continue
        company = _company(fact)
        value = _value(fact)
        if company and value:
            stale_candidates.append(
                (f"What stale evidence is recorded for {company}?", "stale", [fact["id"]], [company, value])
            )

    language_candidates: list[Candidate] = []
    typo_candidates: list[Candidate] = []
    synonym_candidates: list[Candidate] = []
    if flight_controller_fact:
        fact, product, city = flight_controller_fact
        company = _company(fact)
        language_candidates.extend(
            [
                (f"किसने {product} खरीदा?", "hindi", [fact["id"]], [company, product]),
                (f"ಯಾರು {product} ಖರೀದಿಸಿದರು?", "kannada", [fact["id"]], [company, product]),
            ]
        )
        typo_candidates.append(
            (f"Who bought {_typo(product)} in {city}?", "typo", [fact["id"]], [company, product])
        )
        synonym_candidates.append(
            (f"Which customer bought an FC board in {city}?", "synonym", [fact["id"]], [company, product])
        )

    source_candidates: list[Candidate] = []
    for fact in sorted(facts, key=lambda item: item["id"]):
        if fact["claim_type"].lower() not in {"product interest", "tender", "hiring", "website activity"}:
            continue
        if fact["state"] not in {"Confirmed", "Probable"}:
            continue
        company = _company(fact)
        value = _value(fact)
        if company and value:
            source_candidates.append(
                (
                    f"What {fact['claim_type'].lower()} is on record for {company}?",
                    "claim_type",
                    [fact["id"]],
                    [company, value],
                )
            )

    candidates: list[dict] = []
    for group, count in (
        (purchase_candidates, 8),
        (gstin_candidates, 6),
        (pin_candidates, 4),
        (stale_candidates, 1),
        (language_candidates[:1], 1),
        (language_candidates[1:], 1),
        (typo_candidates, 1),
        (synonym_candidates, 1),
        (source_candidates, 7),
    ):
        _extend(candidates, group, count, limit)

    for group in (purchase_candidates, gstin_candidates, pin_candidates, source_candidates):
        _extend(candidates, group, limit, limit)
    if len(candidates) < limit:
        raise ValueError(f"Only {len(candidates)} evidence-based questions can be made from {len(facts)} facts.")
    return candidates[:limit]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=QUESTIONS_PATH)
    parser.add_argument("--count", type=int, default=30)
    args = parser.parse_args()
    questions = make_questions(limit=args.count)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(questions, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(questions)} candidate questions to {args.output}")


if __name__ == "__main__":
    main()
