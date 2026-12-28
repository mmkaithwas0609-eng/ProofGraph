"""W1 - the Simulator page. Runs in memory: no stored data is read or changed."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ai import simulate

router = APIRouter()


class SimulateIn(BaseModel):
    seed: int = Field(7, ge=1, le=99_999)
    companies: int = Field(24, ge=12, le=60)
    noise: float = Field(0.35, ge=0, le=0.8)
    shared_ips: float = Field(0.3, ge=0, le=1)
    merge_threshold: float = Field(0.90, ge=0.5, le=0.99)
    probable_threshold: float = Field(0.50, ge=0.1, le=0.9)
    guard: bool = True
    pan_linking: bool = True
    normalise: bool = True
    pin_typo: bool = True
    days_ahead: int = Field(0, ge=0, le=730)
    events: list[Literal["order", "session", "tender"]] = Field(default_factory=list, max_length=30)
    labels: list[tuple[str, str, Literal["same", "different"]]] = Field(default_factory=list, max_length=100)


@router.post("/simulate")
def run(body: SimulateIn):
    return simulate.run(body.model_dump())


@router.post("/simulate/benchmark")
def benchmark(body: SimulateIn):
    return simulate.benchmark(body.model_dump())
