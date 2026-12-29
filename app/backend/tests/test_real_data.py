"""The real public dataset, the switch between datasets, and the fallback to synthetic data."""
from __future__ import annotations

import csv
import shutil

import pytest
from fastapi.testclient import TestClient

import db
from ai import alerts, learned
from ai.facts import get_facts
from ai.keyword import search_keyword

FILES = ("records_real.csv", "records_demo600.csv", "truth_demo600.csv")


@pytest.fixture
def folder(tmp_path, monkeypatch):
    for name in FILES:
        shutil.copy(db.STATIC / name, tmp_path)
    monkeypatch.setenv("PROOFGRAPH_DATA", str(tmp_path))
    monkeypatch.setenv("DATASET", "real")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("REQUIRE_SIGN_IN", raising=False)
    return tmp_path


@pytest.fixture
def client(folder):
    from app_factory import create_app
    return TestClient(create_app())


SYNTHETIC = {"X-Dataset": "synthetic"}


def test_real_rows_hold_nothing_invented():
    rows = list(csv.DictReader((db.STATIC / "records_real.csv").open(encoding="utf-8")))
    assert len(rows) > 2000
    for row in rows:
        assert row["record_type"] in ("udyam", "tender", "buyer")
        assert not any(row[f] for f in ("gstin", "pan", "phone", "email", "ip_address"))


def test_real_is_the_default_and_synthetic_is_one_header_away(client):
    reply = client.get("/api/health")
    assert reply.json()["dataset"] == "real" and reply.json()["fallback_reason"] == ""
    assert reply.headers["x-dataset-used"] == "real"
    other = client.get("/api/health", headers=SYNTHETIC).json()
    assert other["dataset"] == "synthetic" and other["records"] == 600


def test_every_page_endpoint_answers_on_real_data(client):
    account = client.get("/api/leads").json()[0]["account_id"]
    paths = ["/api/metrics", "/api/review", "/api/leads", "/api/territory?pin=560058", "/api/search?q=aerospace",
             f"/api/account/{account}", "/api/privacy/person?q=a", "/api/v1/pipeline", f"/api/v1/graph/{account}",
             "/api/v1/network", "/api/v1/explain/presets", "/api/v1/explain/records?q=aero",
             f"/api/v1/explain/fact?account_id={account}", "/api/v1/alerts", "/api/v1/upload/samples",
             *(f"/api/v1/segments?by={by}" for by in ("district", "build", "stage", "source"))]
    for path in paths:
        assert client.get(path).status_code == 200, path


def test_accuracy_is_quoted_from_the_synthetic_test_set(client):
    real = client.get("/api/metrics").json()
    measured = client.get("/api/metrics", headers=SYNTHETIC).json()
    assert real["measured_on"] == "demo600" and real["errors"] == []
    assert real["proofgraph"] == measured["proofgraph"] and real["naive"] == measured["naive"]


def test_saved_benchmark_matches_the_current_matcher():
    from eval.save_benchmark import measure
    now, saved = measure(), db.benchmark()
    assert now["metrics"] == saved["metrics"]
    assert now["learned"]["weights"] == pytest.approx(saved["learned"]["weights"], abs=1e-6)


@pytest.mark.parametrize("damage", ["missing", "empty", "wrong columns"])
def test_unusable_real_data_falls_back_to_synthetic(folder, damage):
    path = folder / "records_real.csv"
    if damage == "missing":
        path.unlink()
    else:
        path.write_text("" if damage == "empty" else "a,b\n1,2\n", encoding="utf-8")
    from app_factory import create_app
    client = TestClient(create_app())
    reply = client.get("/api/health")
    assert reply.json()["dataset"] == "synthetic" and reply.json()["records"] == 600
    assert "real data could not be loaded" in reply.json()["fallback_reason"]
    assert reply.headers["x-dataset-fallback"]
    assert client.post("/api/v1/ask", json={"question": "Who bought LiDAR?"}).status_code == 200


def test_writes_to_one_dataset_leave_the_other_alone(client):
    before = client.get("/api/health", headers=SYNTHETIC).json()["records"]
    body = "Company,PIN,Item,Order Date\nCheck Upload Drones Pvt Ltd,560058,LiDAR,2026-12-20\n"
    reply = client.post("/api/v1/upload/live", files={"file": ("x.csv", body, "text/csv")}, data={"record_type": "order"})
    assert reply.status_code == 200 and reply.json()["rows_added"] == 1
    assert client.get("/api/health", headers=SYNTHETIC).json()["records"] == before
    start = client.post("/api/v1/dataset/demo600").json()["records"]
    assert start == len(list(csv.DictReader((db.STATIC / "records_real.csv").open(encoding="utf-8"))))
    assert client.post("/api/dataset/regenerate", json={"seed": 1, "companies": 20, "noise": 0.2}).status_code == 409


def test_every_bid_reaches_its_own_buyer(folder):
    store = db.Store()
    buyers = [a for a in store.accounts if a["signals"]]
    assert sum(len(a["signals"]) for a in buyers) == 116
    for account in buyers:
        assert {s["name"] for s in account["signals"]} == {account["records"][0]["name"]}
        assert account["records"][0]["type"] == "buyer"
    assert learned.model(store) is None and learned.shown(store)["weights"]


def test_an_llp_and_a_limited_company_raise_an_alert(folder):
    found = alerts.current(db.Store())
    assert found and {a["trigger"] for a in found} == {"legal_form"}
    assert all(a["suggested_action"] == "split" for a in found)


@pytest.mark.parametrize("question, word", [
    ("Which companies are registered for batteries?", "Batteries"),
    ("Who has a tender for a BLDC drone motor?", "BLDC DRONE MOTOR"),
    ("Which department wants a rescue drone?", "RESCUE DRONE"),
    ("Asteria Aerospace", "ASTERIA AEROSPACE"),
])
def test_ask_finds_real_facts_with_a_public_source(folder, question, word):
    facts = get_facts(db.Store())
    by_id = {f["id"]: f for f in facts}
    top = [by_id[h["fact_id"]] for h in search_keyword(question, facts, k=8)]
    assert any(word.lower() in f["text"].lower() for f in top), [f["text"][:90] for f in top]
    assert all(f["source_url"].startswith("https://") for f in top)
