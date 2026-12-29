"""M4 - the Round 2 endpoints (search, brief, territory, metrics, review, leads, privacy, dataset).

Response shapes live in schemas.py and are frozen: the frontend depends on them.
"""
from __future__ import annotations

import os
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request

import privacy
import schemas
import search
from api.deps import get_store
from db import Store, meta, on_vercel, round_floats

router = APIRouter()


@router.get("/health", response_model=schemas.Health)
def health(request: Request, store: Store = Depends(get_store)):
    seed = meta(store.con, "seed")
    return {"db": True, "records": len(store.rows), "accounts": len(store.accounts),
            "dataset_seed": int(seed) if seed is not None else None,
            "dataset": "real" if store.is_real else "synthetic",
            "fallback_reason": request.state.dataset_fallback,
            "storage": "temporary" if on_vercel() and not (store.is_real is False and os.environ.get("DATABASE_URL")) else "kept"}


@router.get("/search", response_model=schemas.SearchResult)
def search_accounts(q: str = Query("", max_length=100), store: Store = Depends(get_store)):
    return search.search(store, q)


@router.get("/account/{account_id}", response_model=schemas.Account)
def account(account_id: str, days_ahead: int = Query(0, ge=0, le=730), store: Store = Depends(get_store)):
    brief = search.account_brief(store, account_id, days_ahead)
    if brief is None:
        raise HTTPException(status_code=404, detail="No such account")
    return brief


@router.get("/territory", response_model=schemas.Territory)
def territory(pin: Optional[str] = None, district: Optional[str] = None, build: Optional[str] = None,
              store: Store = Depends(get_store)):
    return search.territory(store, pin, district, build)


@router.get("/metrics", response_model=schemas.Metrics)
def metrics(store: Store = Depends(get_store)):
    return round_floats(store.metrics, 4)


@router.get("/review", response_model=list[schemas.ReviewPair])
def review(store: Store = Depends(get_store)):
    return round_floats(store.review[:30], 4)


@router.post("/review/label", response_model=schemas.Metrics)
def review_label(body: schemas.LabelIn, store: Store = Depends(get_store)):
    if body.a_id not in store.rec_by_id or body.b_id not in store.rec_by_id or body.a_id == body.b_id:
        raise HTTPException(status_code=404, detail="Unknown record id")
    store.add_label(body.a_id, body.b_id, body.label)
    return round_floats(store.metrics, 4)


@router.get("/leads", response_model=list[schemas.Lead])
def leads(store: Store = Depends(get_store)):
    return search.leads(store)


@router.get("/privacy/person", response_model=list[schemas.Person])
def find_person(q: str = Query("", max_length=100), store: Store = Depends(get_store)):
    return privacy.find_person(store, q)


@router.post("/privacy/erase", response_model=schemas.Receipt)
def erase(body: schemas.EraseIn, store: Store = Depends(get_store)):
    receipt = privacy.erase_person(store, body.person_key)
    if receipt is None:
        raise HTTPException(status_code=404, detail="No such person")
    return receipt


@router.post("/dataset/regenerate", response_model=schemas.RegenerateOut)
def regenerate(body: schemas.RegenerateIn, store: Store = Depends(get_store)):
    if store.is_real:
        raise HTTPException(status_code=409, detail="Real records cannot be generated. Switch to the synthetic test data first.")
    noise = min(body.noise, 0.8)  # M1's generator accepts 0 to 0.8
    return round_floats(store.regenerate(body.seed, body.companies, noise, body.records), 4)
