"""M4 - build the FastAPI app. main.py calls create_app(); tests pass their own Store."""
from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api import routes_core, routes_import
from db import Store
from settings import get_settings

DESCRIPTION = "Team MARSZ · Code Red '26 · Think Robotics PS 01. Every customer fact, with its proof."


def create_app(store: Store | None = None) -> FastAPI:
    app = FastAPI(title="ProofGraph API", version="1.1", description=DESCRIPTION)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(get_settings().allowed_origins),
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Content-Type", "Authorization"],
    )
    app.state.store = store if store is not None else Store()
    app.include_router(routes_core.router, prefix="/api", tags=["core"])
    app.include_router(routes_import.router, prefix="/api/v1", tags=["import"])
    return app
