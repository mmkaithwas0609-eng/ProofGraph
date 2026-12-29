"""M4 - shared FastAPI dependencies.

Routes never import a global store; they ask for one with Depends(get_store).
That lets tests build an app around their own small Store, and later lets each
seller (tenant) get their own Store.
"""
from __future__ import annotations

from fastapi import Request, Response

from db import Store


def get_store(request: Request, response: Response) -> Store:
    wanted = request.headers.get("x-dataset") or request.query_params.get("dataset")
    store, reason = request.app.state.hub.pick(wanted)
    request.state.dataset_fallback = reason
    response.headers["X-Dataset-Used"] = "real" if store.is_real else "synthetic"
    if reason:
        response.headers["X-Dataset-Fallback"] = reason
    return store
