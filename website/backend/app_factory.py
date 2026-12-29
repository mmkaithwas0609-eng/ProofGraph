"""M4 - build the FastAPI app. main.py calls create_app(); tests pass their own Store."""
from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api import routes_core, routes_import, routes_rep
from datasets import DatasetHub
from db import Store, on_vercel
from settings import LAN_ORIGIN_REGEX, get_settings

DESCRIPTION = "Team MARSZ · Code Red '26 · Think Robotics PS 01. Every customer fact, with its proof."


def create_app(store: Store | None = None) -> FastAPI:
    app = FastAPI(title="ProofGraph API", version="1.1", description=DESCRIPTION)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(get_settings().allowed_origins),
        allow_origin_regex=LAN_ORIGIN_REGEX if get_settings().allow_lan else None,
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Content-Type", "Authorization", "X-Dataset"],
        expose_headers=["X-Dataset-Used", "X-Dataset-Fallback"],
    )
    app.state.hub = DatasetHub(store)
    app.state.store = app.state.hub.main
    app.include_router(routes_core.router, prefix="/api", tags=["core"])
    # The same routes under /api/v1, as in the API contract (every new endpoint lives there).
    app.include_router(routes_core.router, prefix="/api/v1", include_in_schema=False)
    app.include_router(routes_import.router, prefix="/api/v1", tags=["import"])
    return app


from starlette.middleware import Middleware  # noqa: E402
from starlette.middleware.base import BaseHTTPMiddleware  # noqa: E402

import auth  # noqa: E402
from ai.vectors import start_precompute  # noqa: E402
from api import routes_alerts, routes_ask, routes_auth, routes_explain, routes_live, routes_simulate  # noqa: E402

_create_base_app = create_app


def create_app(store: Store | None = None) -> FastAPI:
    app = _create_base_app(store)
    app.user_middleware.append(Middleware(BaseHTTPMiddleware, dispatch=auth.guard))
    app.middleware_stack = None
    app.include_router(routes_explain.router, prefix="/api/v1", tags=["how it works"])
    app.include_router(routes_alerts.router, prefix="/api/v1", tags=["alerts"])
    app.include_router(routes_rep.router, prefix="/api/v1", tags=["rep"])
    app.include_router(routes_live.router, prefix="/api/v1", tags=["live upload"])
    app.include_router(routes_simulate.router, prefix="/api/v1", tags=["simulator"])
    app.include_router(routes_auth.router, prefix="/api/v1", tags=["sign-in"])
    app.include_router(routes_ask.router)
    if not on_vercel():   # Ollama never runs beside the hosted copy, so there is nothing to prepare there
        app.router.add_event_handler("startup", lambda: start_precompute(app.state.store))
    return app
