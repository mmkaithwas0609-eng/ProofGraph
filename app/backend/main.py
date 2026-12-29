"""M4 - ProofGraph API entry point.

Run from the backend folder:
    python -m uvicorn main:app --port 8001
Then open http://localhost:8001/docs to try every endpoint.

The routes live in api/, the app is built in app_factory.py, settings in settings.py.
"""
from __future__ import annotations

import os

import settings  # noqa: F401  (reads backend/.env first, so it can choose another dataset)

os.environ.setdefault("DATASET", "real")

from app_factory import create_app  # noqa: E402

app = create_app()   # loads the dataset into SQLite on first run, then resolves everything
store = app.state.store
