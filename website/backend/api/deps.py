"""M4 - shared FastAPI dependencies.

Routes never import a global store; they ask for one with Depends(get_store).
That lets tests build an app around their own small Store, and later lets each
seller (tenant) get their own Store.
"""
from __future__ import annotations

from fastapi import Request

from db import Store


def get_store(request: Request) -> Store:
    return request.app.state.store
