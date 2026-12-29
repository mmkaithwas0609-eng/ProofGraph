"""W1 (shared with the app) - suspected false merges: list, live stream, split or keep.

The stream uses server-sent events. A browser opens it with `new EventSource(url)`:
    event: snapshot   every open alert, sent on connect and after each change
    event: alert      one new alert, sent as soon as it fires
"""
from __future__ import annotations

import asyncio
import json
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

import auth
from ai import alerts
from api.deps import get_store
from db import Store, on_vercel

router = APIRouter()
POLL_SECONDS = 0.5
KEEPALIVE_SECONDS = 15
MAX_STREAM_SECONDS = 25 if on_vercel() else 600     # browsers reconnect on their own; this stops abandoned streams piling up


class ResolveIn(BaseModel):
    action: Literal["split", "keep"]


@router.get("/alerts")
def list_alerts(history: int = Query(20, ge=0, le=100), store: Store = Depends(get_store)):
    return {"alerts": alerts.current(store), "history": alerts.history(store, history)}


def _event(name: str, data) -> str:
    return f"event: {name}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def event_stream(store: Store, disconnected, seconds: float = MAX_STREAM_SECONDS):
    """`disconnected` is an async function that says whether the reader has gone."""
    revision, known, waited = store.revision, set(), 0.0
    found = await run_in_threadpool(alerts.current, store)
    known = {a["id"] for a in found}
    yield "retry: 2000\n\n" + _event("snapshot", found)
    quiet = 0.0
    while waited < seconds and not await disconnected():
        await asyncio.sleep(POLL_SECONDS)
        waited += POLL_SECONDS
        quiet += POLL_SECONDS
        if store.revision != revision:
            revision = store.revision
            found = await run_in_threadpool(alerts.current, store)
            for alert in found:
                if alert["id"] not in known:
                    yield _event("alert", alert)
            known = {a["id"] for a in found}
            yield _event("snapshot", found)
            quiet = 0.0
        elif quiet >= KEEPALIVE_SECONDS:
            yield ": still here\n\n"
            quiet = 0.0


@router.get("/alerts/stream")
async def stream(request: Request, store: Store = Depends(get_store)):
    return StreamingResponse(event_stream(store, request.is_disconnected), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/alerts/{alert_id}/resolve")
def resolve_alert(alert_id: str, body: ResolveIn, request: Request, store: Store = Depends(get_store)):
    user = auth.user_for(store, auth.bearer(request))
    out = alerts.resolve(store, alert_id, body.action, by=user["name"] if user else "")
    if out is None:
        raise HTTPException(status_code=404, detail="No open alert with this id. It may already be resolved.")
    return out
