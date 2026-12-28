"""M4 - ProofGraph API entry point.

Run from the backend folder:
    python -m uvicorn main:app --port 8000
Then open http://localhost:8000/docs to try every endpoint.

The routes live in api/, the app is built in app_factory.py, settings in settings.py.
"""
from __future__ import annotations

from app_factory import create_app

app = create_app()   # loads data/records.csv into data/proofgraph.db on first run, then resolves everything
store = app.state.store
