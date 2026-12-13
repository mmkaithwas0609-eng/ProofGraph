"""M4 - FastAPI routes for ProofGraph (build plan section 6).

Run from the backend folder:
    uvicorn main:app --port 8000
Then open http://localhost:8000/docs to try every endpoint.
"""
from __future__ import annotations

from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

import privacy
import schemas
import search
from db import Store, meta, round_floats

app = FastAPI(title="ProofGraph API", version="1.0", description="Team MARSZ · Code Red '26 · Think Robotics PS 01")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

store = Store()  # loads data/records.csv into data/proofgraph.db on first run, then resolves everything


@app.get("/api/health", response_model=schemas.Health)
def health():
    seed = meta(store.con, "seed")
    return {"db": True, "records": len(store.rows), "accounts": len(store.accounts),
            "dataset_seed": int(seed) if seed is not None else None}


@app.get("/api/search", response_model=schemas.SearchResult)
def search_accounts(q: str = Query("", max_length=100)):
    return search.search(store, q)


@app.get("/api/account/{account_id}", response_model=schemas.Account)
def account(account_id: str, days_ahead: int = Query(0, ge=0, le=730)):
    brief = search.account_brief(store, account_id, days_ahead)
    if brief is None:
        raise HTTPException(status_code=404, detail="No such account")
    return brief


@app.get("/api/territory", response_model=schemas.Territory)
def territory(pin: Optional[str] = None, district: Optional[str] = None, build: Optional[str] = None):
    return search.territory(store, pin, district, build)


@app.get("/api/metrics", response_model=schemas.Metrics)
def metrics():
    return round_floats(store.metrics, 4)


@app.get("/api/review", response_model=list[schemas.ReviewPair])
def review():
    return round_floats(store.review[:30], 4)


@app.post("/api/review/label", response_model=schemas.Metrics)
def review_label(body: schemas.LabelIn):
    if body.a_id not in store.rec_by_id or body.b_id not in store.rec_by_id or body.a_id == body.b_id:
        raise HTTPException(status_code=404, detail="Unknown record id")
    store.add_label(body.a_id, body.b_id, body.label)
    return round_floats(store.metrics, 4)


@app.get("/api/leads", response_model=list[schemas.Lead])
def leads():
    return search.leads(store)


@app.get("/api/privacy/person", response_model=list[schemas.Person])
def find_person(q: str = Query("", max_length=100)):
    return privacy.find_person(store, q)


@app.post("/api/privacy/erase", response_model=schemas.Receipt)
def erase(body: schemas.EraseIn):
    receipt = privacy.erase_person(store, body.person_key)
    if receipt is None:
        raise HTTPException(status_code=404, detail="No such person")
    return receipt


@app.post("/api/dataset/regenerate", response_model=schemas.RegenerateOut)
def regenerate(body: schemas.RegenerateIn):
    noise = min(body.noise, 0.8)  # M1's generator accepts 0 to 0.8
    return round_floats(store.regenerate(body.seed, body.companies, noise, body.records), 4)
