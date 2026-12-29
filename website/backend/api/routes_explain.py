"""W1 - read-only endpoints behind the "How it works" pages. Contract: docs/HOW_IT_WORKS.md."""
from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from ai import explain, graph, segments
from api.deps import get_store
from db import Store, round_floats

router = APIRouter()


@router.get("/pipeline")
def pipeline(account_id: Optional[str] = Query(None, max_length=20), store: Store = Depends(get_store)):
    out = explain.pipeline(store, account_id)
    if out is None:
        raise HTTPException(status_code=404, detail="No such account")
    return round_floats(out, 4)


@router.get("/model")
def model_in_use():
    """Which matcher makes the real decisions. The learned weights are only shown and used to raise alerts."""
    return {"in_use": "rules", "versions": []}


@router.get("/graph/{account_id}")
def account_graph(account_id: str, store: Store = Depends(get_store)):
    out = graph.build(store, account_id)
    if out is None:
        raise HTTPException(status_code=404, detail="No such account")
    return out


@router.get("/network")
def whole_network(store: Store = Depends(get_store)):
    return graph.network(store)


@router.get("/explain/pair")
def explain_pair(a: str = Query(max_length=20), b: str = Query(max_length=20), store: Store = Depends(get_store)):
    out = explain.pair(store, a, b)
    if out is None:
        raise HTTPException(status_code=404, detail="Pick two different records that exist")
    return round_floats(out, 6)


@router.get("/explain/presets")
def explain_presets(store: Store = Depends(get_store)):
    return explain.presets(store)


@router.get("/explain/records")
def explain_records(q: str = Query("", max_length=100), store: Store = Depends(get_store)):
    return explain.find_records(store, q)


@router.get("/explain/fact")
def explain_fact(account_id: str = Query(max_length=20), fact: str = Query("", max_length=40),
                 days_ahead: int = Query(0, ge=0, le=730), index: Optional[int] = Query(None, ge=0),
                 store: Store = Depends(get_store)):
    out = explain.fact(store, account_id, fact, days_ahead, index)
    if out is None:
        raise HTTPException(status_code=404, detail="No such account or fact")
    return round_floats(out, 6)


@router.get("/segments")
def list_segments(by: Literal["district", "build", "stage", "source"] = "district", store: Store = Depends(get_store)):
    return segments.segments(store, by)
