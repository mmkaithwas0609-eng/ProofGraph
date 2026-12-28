"""M4 - shared test fixtures.

`small_client` builds a fresh app around a 300-record demo Store in a temporary
folder, so tests that change data never touch backend/data or each other.
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))


def _small_data(tmp: Path) -> Path:
    data = tmp / "data"
    shutil.copytree(BACKEND / "data", data, ignore=shutil.ignore_patterns("*.db*", "models"))
    if not (data / "records_demo.csv").exists():
        import generator
        out = tmp / "gen"
        generator.make_dataset(seed=10, noise=0.35, output_dir=out, records_wanted=300)
        shutil.copy(out / "records.csv", data / "records_demo.csv")
        shutil.copy(out / "truth.csv", data / "truth_demo.csv")
    return data


@pytest.fixture
def small_store(tmp_path, monkeypatch):
    monkeypatch.setenv("PROOFGRAPH_DATA", str(_small_data(tmp_path)))
    monkeypatch.setenv("DATASET", "demo")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    from db import Store
    return Store()


@pytest.fixture
def small_client(small_store):
    from fastapi.testclient import TestClient

    from app_factory import create_app
    with TestClient(create_app(small_store)) as client:
        yield client


@pytest.fixture
def demo600_store(tmp_path, monkeypatch):
    """The 600-row finale set with its planted cases."""
    monkeypatch.setenv("PROOFGRAPH_DATA", str(_small_data(tmp_path)))
    monkeypatch.setenv("DATASET", "demo600")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("REQUIRE_SIGN_IN", raising=False)
    monkeypatch.delenv("SIGNUP_CODE", raising=False)
    from db import Store
    return Store()


@pytest.fixture
def demo600_client(demo600_store):
    from fastapi.testclient import TestClient

    from app_factory import create_app
    with TestClient(create_app(demo600_store)) as client:
        yield client
