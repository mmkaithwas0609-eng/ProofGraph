"""Generate reviewable question candidates from the configured fact provider."""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from ai.facts import Fact, get_facts


EVAL_DIR = Path(__file__).resolve().parent
QUESTIONS_PATH = EVAL_DIR / "questions.json"
_COMPANY = re.compile(
    r"^(.+?)\s+(?:bought|asked about|has a tender for|is hiring for|viewed|has Udyam registration|has GSTIN)\b",
    re.IGNORECASE,
)
_PURCHASE = re.compile(
    r"\bbought\s+(.+),\s+(?:gst|order|udyam|tender|enquiry|web session|job post)\s+\d+\s+days ago\b",
    re.IGNORECASE,
)
_GSTIN = re.compile(r"\b\d{2}[A-Z0-9]{13}\b", re.IGNORECASE)
_PIN = re.compile(r"\bPIN\s+(\d{6})\b", re.IGNORECASE)
_CITY = re.compile(r";\s*([^;,]+),\s*PIN\s+\d{6}", re.IGNORECASE)


def _company(fact: Fact) -> str:
    match = _COMPANY.search(fact["text"])
    return match.group(1).strip() if match else fact["account_id"]


def _add(
    out: list[dict],
    question: str,
    question_type: str,
    fact_ids: list[str],
    expected_terms: list[str],
) -> None:
    if not question or not fact_ids or not expected_terms:
        return
    if any(item["question"] == question for item in out):
        return
    out.append(
        {
            "id": f"Q-{len(out) + 1:03d}",
            "question": question,
            "type": question_type,
            "gold_fact_ids": list(dict.fromkeys(fact_ids)),
            "expected_terms": list(dict.fromkeys(expected_terms)),
        }
    )


def make_questions(facts: list[Fact] | None = None, limit: int = 30) -> list[dict]:
    facts = facts if facts is not None else get_facts()
    if limit <= 0:
        return []
    candidates: list[dict] = []
    products = [fact for fact in facts if fact["claim_type"].lower() in {"product purchased", "bought"}]
    gstins = [fact for fact in facts if fact["claim_type"].lower() == "gstin"]
    pins: dict[tuple[str, str], list[Fact]] = {}
    for fact in facts:
        pin = _PIN.search(fact["text"])
        if pin:
            pins.setdefault((fact["account_id"], pin.group(1)), []).append(fact)

    for fact in products:
        product = _PURCHASE.search(fact["text"])
        city = _CITY.search(fact["text"])
        if product and city:
            company = _company(fact)
            _add(
                candidates,
                f"Who bought {product.group(1)} in {city.group(1)}?",
                "purchase_city",
                [fact["id"]],
                [company, product.group(1)],
            )
    for fact in gstins:
        gstin = _GSTIN.search(fact["text"])
        if gstin:
            _add(
                candidates,
                f"What is the GSTIN of {_company(fact)}?",
                "gstin",
                [fact["id"]],
                [gstin.group(0)],
            )
    for (account_id, pin), account_facts in sorted(pins.items()):
        fact = account_facts[0]
        _add(
            candidates,
            f"Which account is registered at PIN {pin}?",
            "pin",
            [item["id"] for item in account_facts],
            [pin],
        )

    stale = next((fact for fact in facts if fact["state"] == "Stale"), None)
    if stale:
        _add(
            candidates,
            f"What stale information is recorded for {_company(stale)}?",
            "stale",
            [stale["id"]],
            [_company(stale)],
        )

    pune_purchase = next(
        (
            fact for fact in products
            if "Pune" in fact["text"]
            and (purchase := _PURCHASE.search(fact["text"]))
            and "flight controller" in purchase.group(1).lower()
        ),
        products[0] if products else None,
    )
    if pune_purchase:
        company = _company(pune_purchase)
        product = _PURCHASE.search(pune_purchase["text"])
        product_name = product.group(1) if product else "flight controllers"
        _add(
            candidates,
            f"पुणे में किसने {product_name} खरीदे?",
            "hindi",
            [pune_purchase["id"]],
            [company, product_name],
        )
        _add(
            candidates,
            f"ಪುಣೆಯಲ್ಲಿ ಯಾರು {product_name} ಖರೀದಿಸಿದರು?",
            "kannada",
            [pune_purchase["id"]],
            [company, product_name],
        )
        typo_product = re.sub(r"flight", "fligt", product_name, flags=re.IGNORECASE)
        _add(
            candidates,
            f"Who bought {typo_product} in Pune?",
            "typo",
            [pune_purchase["id"]],
            [company, product_name],
        )
        _add(
            candidates,
            "Which Pune customer bought an FC board?",
            "synonym",
            [pune_purchase["id"]],
            [company, product_name],
        )

    source_facts = [fact for fact in facts if fact["claim_type"].lower() not in {"gstin", "product purchased", "bought"}]
    for fact in source_facts:
        _add(
            candidates,
            f"What does {_company(fact)} have in its {fact['claim_type'].lower()} evidence?",
            "claim_type",
            [fact["id"]],
            [_company(fact)],
        )

    templates = (
        "What evidence is recorded for {company}?",
        "Which record mentions {company}?",
        "Summarize the available evidence for {company}.",
    )
    index = 0
    while len(candidates) < limit and facts:
        fact = facts[index % len(facts)]
        template = templates[(index // len(facts)) % len(templates)]
        _add(
            candidates,
            template.format(company=_company(fact)),
            "general",
            [fact["id"]],
            [_company(fact)],
        )
        index += 1
        if index > len(facts) * len(templates) * 2:
            raise ValueError(f"Only {len(candidates)} distinct questions can be made from {len(facts)} facts.")
    return candidates[:limit]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=QUESTIONS_PATH)
    parser.add_argument("--count", type=int, default=30)
    args = parser.parse_args()
    questions = make_questions(limit=args.count)
    if len(questions) < args.count:
        raise SystemExit(f"Only generated {len(questions)} questions; requested {args.count}.")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(questions, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(questions)} candidate questions to {args.output}")


if __name__ == "__main__":
    main()
