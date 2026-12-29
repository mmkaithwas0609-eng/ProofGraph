"""Name normalization and BM25 keyword retrieval over fact text."""
from __future__ import annotations

import re
from typing import Iterable

from rank_bm25 import BM25Okapi
from rapidfuzz import fuzz, process

from .facts import Fact, get_facts


_WORD_TOKEN = re.compile(r"[a-z0-9]+", re.IGNORECASE)
_QUERY_STOPWORDS = {
    "a",
    "an",
    "and",
    "are",
    "at",
    "be",
    "by",
    "customer",
    "did",
    "do",
    "does",
    "evidence",
    "for",
    "from",
    "how",
    "in",
    "is",
    "it",
    "of",
    "on",
    "or",
    "record",
    "recorded",
    "registered",
    "the",
    "to",
    "was",
    "when",
    "where",
    "which",
    "who",
    "why",
}
_QUERY_SYNONYMS = (
    (re.compile(r"\ban[\W_]+fc[\W_]+board\b", re.IGNORECASE), "a flight controller"),
    (re.compile(r"\bfc[\W_]+board\b", re.IGNORECASE), "flight controller"),
    (re.compile(r"\bproduct[\W_]+interest\b", re.IGNORECASE), "asked about"),
)


def clean_name(value: str) -> str:
    """Normalize common Indian company-name variants and strip punctuation."""
    text = str(value or "").lower()
    text = re.sub(r"\bm\s*/\s*s\.?\b", " ", text)
    text = re.sub(r"\b(shri|shree)\b", "sri", text)
    text = re.sub(r"\bpvt\.?\s+ltd\.?\b", "private limited", text)
    text = re.sub(r"\bpvt\.?\b", "private", text)
    text = re.sub(r"\bltd\.?\b", "limited", text)
    text = re.sub(r"[^a-z0-9\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def tokenize(value: str) -> list[str]:
    """Tokenize text while retaining GSTINs and six-digit PINs as single terms."""
    normalized = clean_name(value)
    return [match.group(0).lower() for match in _WORD_TOKEN.finditer(normalized)]


def expand_query(query: str) -> str:
    """Replace known product shorthand with the matching evidence vocabulary."""
    for pattern, replacement in _QUERY_SYNONYMS:
        query = pattern.sub(replacement, query)
    return query


def repair_query_tokens(query: str, vocabulary: Iterable[str], cutoff: int = 85) -> list[str]:
    """Replace out-of-vocabulary query terms with close vocabulary terms."""
    vocab = sorted(set(vocabulary))
    repaired = []
    for token in tokenize(query):
        if token in _QUERY_STOPWORDS:
            continue
        if token in vocab:
            repaired.append(token)
            continue
        if token.isdigit() or (len(token) >= 12 and any(char.isdigit() for char in token)):
            repaired.append(token)
            continue
        match = process.extractOne(token, vocab, scorer=fuzz.ratio, score_cutoff=cutoff)
        repaired.append(match[0] if match else token)
    return repaired


class KeywordIndex:
    def __init__(self, facts: list[Fact]):
        self.facts = facts
        self.tokens = [tokenize(fact["text"]) for fact in facts]
        self.vocabulary = {token for document in self.tokens for token in document}
        self.bm25 = BM25Okapi(self.tokens) if self.tokens else None

    def search(self, query: str, k: int = 50) -> list[dict]:
        if not query.strip() or not self.facts or self.bm25 is None:
            return []
        query_tokens = repair_query_tokens(expand_query(query), self.vocabulary)
        if not query_tokens:
            return []
        raw_scores = self.bm25.get_scores(query_tokens)
        hits = []
        for index, (fact, score, document) in enumerate(zip(self.facts, raw_scores, self.tokens)):
            matched_terms = sorted(set(query_tokens).intersection(document))
            if score > 0 or matched_terms:
                hits.append(
                    {
                        "fact_id": fact["id"],
                        "bm25_raw": float(score),
                        "matched_terms": matched_terms,
                    }
                )
        hits.sort(key=lambda hit: (-hit["bm25_raw"], hit["fact_id"]))
        return hits[:max(0, k)]


_LAST_INDEX: tuple[list[Fact], int, KeywordIndex] | None = None


def search_keyword(query: str, facts: list[Fact] | None = None, k: int = 50) -> list[dict]:
    """Search, reusing the last index while the caller passes the very same list of facts."""
    global _LAST_INDEX
    facts = facts if facts is not None else get_facts()
    last = _LAST_INDEX
    if last is None or last[0] is not facts or last[1] != len(facts):
        last = _LAST_INDEX = (facts, len(facts), KeywordIndex(facts))
    return last[2].search(query, k)
