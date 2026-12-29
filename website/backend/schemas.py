"""M4 - response shapes from build plan section 6 (FROZEN after Day 1).

FastAPI checks every response against these models, so a wrong shape fails
loudly in testing instead of quietly on demo day.
"""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

State = Literal["Confirmed", "Probable", "Unknown", "Stale"]


class Health(BaseModel):
    db: bool
    records: int
    accounts: int
    dataset_seed: Optional[int]
    dataset: Literal["real", "synthetic"] = "synthetic"
    fallback_reason: str = ""
    storage: Literal["kept", "temporary"] = "kept"


class SearchHit(BaseModel):
    account_id: str
    name: str
    matched_on: Literal["name", "gstin", "phone", "email_domain", "pin"]
    district: Optional[str]
    identity_state: State
    records: int


class SearchResult(BaseModel):
    query: str
    took_ms: int
    results: list[SearchHit]


class Source(BaseModel):
    record_id: str
    type: str
    days_ago: float
    reliability: float
    freshness: float


class Claim(BaseModel):
    fact: str
    value: str
    state: State
    confidence: float
    last_seen_days: float
    origins: int
    pii: bool
    sources: list[Source]


class Identity(BaseModel):
    state: State
    confidence: Optional[float]
    merged: dict[str, int]


class Pitch(BaseModel):
    items: list[str]
    build: Optional[str]
    reason: str
    timing: Optional[str]


class Account(BaseModel):
    account_id: str
    legal_name: str
    identity: Identity
    stage: Literal["Tendering", "Evaluating", "Active buyer", "Repeat due", "Prospect"]
    lifetime_value_inr: int
    last_order_days: Optional[float]
    pitch: Pitch
    claims: list[Claim]


class TerritoryFilter(BaseModel):
    pin: Optional[str]
    district: Optional[str]
    build: Optional[str]


class TerritoryAccount(BaseModel):
    account_id: str
    name: str
    score: float
    lifetime_value_inr: int
    last_order_days: Optional[float]
    stage: str
    top_gap: Optional[str]


class Territory(BaseModel):
    filter: TerritoryFilter
    accounts: list[TerritoryAccount]


class Side(BaseModel):
    match_rate: float
    false_merge_rate: float
    tp: int
    fp: int
    fn: int


class MetricError(BaseModel):
    kind: Literal["wrong_merge", "missed"]
    a: str
    b: str
    evidence: list[str]
    points: float
    probability: float
    in_review_queue: bool


class Metrics(BaseModel):
    identity_records: int
    true_pairs: int
    proofgraph: Side
    naive: Side
    errors: list[MetricError]
    measured_on: Optional[str] = None   # set when the numbers come from another dataset


class ReviewRecord(BaseModel):
    record_id: str
    type: str
    summary: str


class ReviewEvidence(BaseModel):
    strong: list[str]
    weak: list[str]
    against: list[str]


class ReviewPair(BaseModel):
    a: ReviewRecord
    b: ReviewRecord
    probability: float
    points: float
    evidence: ReviewEvidence


class LabelIn(BaseModel):
    a_id: str
    b_id: str
    label: Literal["same", "different"]


class Lead(BaseModel):
    account_id: str
    name: str
    district: Optional[str]
    score: float
    evidence: list[str]


class PersonRecord(BaseModel):
    record_id: str
    type: str
    fields: list[str]
    purpose: str


class Person(BaseModel):
    person_key: str
    name: str
    records: list[PersonRecord]


class EraseIn(BaseModel):
    person_key: str


class Receipt(BaseModel):
    receipt_id: str
    time: str
    person_key: str
    records_changed: int
    fields_erased: list[str]
    kept: str


class RegenerateIn(BaseModel):
    seed: int = 10
    companies: int = Field(60, ge=10, le=600)
    noise: float = Field(0.35, ge=0, le=1)
    records: Optional[int] = Field(None, ge=80, le=5000, description="exact record count; overrides companies")


class RegenerateOut(BaseModel):
    ok: bool
    records: int
    accounts: int
    dataset_seed: int
    companies: int
    noise: float
    match_rate: float
    false_merge_rate: float
