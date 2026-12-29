"""M4 - end-to-end API tests. They run on a temporary copy of data/, so the real CSVs are never touched."""
import os
import shutil
import sys
import tempfile
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))


@pytest.fixture(scope="module")
def client():
    tmp = Path(tempfile.mkdtemp()) / "data"
    shutil.copytree(BACKEND / "data", tmp, ignore=shutil.ignore_patterns("*.db*"))
    before = {k: os.environ.get(k) for k in ("DATASET", "PROOFGRAPH_DATA")}
    os.environ.update(DATASET="full", PROOFGRAPH_DATA=str(tmp))
    from fastapi.testclient import TestClient
    import main
    yield TestClient(main.app)
    shutil.rmtree(tmp.parent, ignore_errors=True)
    for name, value in before.items():   # leave nothing behind for the next test file
        if value is None:
            os.environ.pop(name, None)
        else:
            os.environ[name] = value


def first_account(client, q="nova"):
    hits = client.get("/api/search", params={"q": q}).json()["results"]
    assert hits, f"no account found for {q!r}"
    return hits[0]["account_id"]


def test_health(client):
    body = client.get("/api/health").json()
    assert body["db"] is True and body["records"] > 300 and body["accounts"] > 50


def test_search_by_name_phone_and_pin(client):
    acc = first_account(client)
    brief = client.get(f"/api/account/{acc}").json()
    phone = next(c["value"] for c in brief["claims"] if c["fact"] == "Phone")
    hit = client.get("/api/search", params={"q": phone}).json()["results"][0]
    assert hit["account_id"] == acc and hit["matched_on"] == "phone"
    pin_hits = client.get("/api/search", params={"q": "560058"}).json()["results"]
    assert all(h["matched_on"] == "pin" for h in pin_hits)


def test_search_never_crashes(client):
    for q in ["", "x", "%%%", "29", "@", "0000000000", "a" * 100]:
        assert client.get("/api/search", params={"q": q}).status_code == 200


def test_account_brief_shape_and_404(client):
    acc = first_account(client)
    brief = client.get(f"/api/account/{acc}").json()
    assert brief["identity"]["state"] in {"Confirmed", "Probable", "Unknown", "Stale"}
    assert brief["claims"] and all(isinstance(c["origins"], int) for c in brief["claims"])
    assert all(c["sources"] for c in brief["claims"])
    assert client.get("/api/account/A_999").status_code == 404


def test_freshness_only_lowers_confidence(client):
    acc = first_account(client)
    now = {c["fact"] + c["value"]: c["confidence"] for c in client.get(f"/api/account/{acc}").json()["claims"]}
    later = {c["fact"] + c["value"]: c["confidence"] for c in client.get(f"/api/account/{acc}", params={"days_ahead": 365}).json()["claims"]}
    assert all(later[k] <= now[k] + 1e-9 for k in now)


def test_territory_by_pin(client):
    body = client.get("/api/territory", params={"pin": "560058"}).json()
    assert body["filter"]["district"] == "Bengaluru Urban"
    scores = [a["score"] for a in body["accounts"]]
    assert body["accounts"] and all(s >= 0 for s in scores)


def test_metrics_compare_with_naive(client):
    body = client.get("/api/metrics").json()
    assert 0 <= body["proofgraph"]["false_merge_rate"] <= 0.05
    assert body["naive"]["false_merge_rate"] > body["proofgraph"]["false_merge_rate"]


def test_review_label_rebuilds(client):
    queue = client.get("/api/review").json()
    assert queue
    pair = queue[0]
    after = client.post("/api/review/label", json={"a_id": pair["a"]["record_id"], "b_id": pair["b"]["record_id"], "label": "different"})
    assert after.status_code == 200 and "proofgraph" in after.json()
    remaining = {(p["a"]["record_id"], p["b"]["record_id"]) for p in client.get("/api/review").json()}
    assert (pair["a"]["record_id"], pair["b"]["record_id"]) not in remaining
    assert client.post("/api/review/label", json={"a_id": "nope", "b_id": "R00001", "label": "same"}).status_code == 404


def test_leads_are_public_record_only(client):
    leads = client.get("/api/leads").json()
    assert leads and all(l["evidence"] for l in leads)


def test_privacy_find_and_erase(client):
    people = client.get("/api/privacy/person", params={"q": "gmail"}).json()
    assert people
    person = people[0]
    receipt = client.post("/api/privacy/erase", json={"person_key": person["person_key"]}).json()
    assert receipt["receipt_id"].startswith("DPDP-") and receipt["records_changed"] == len(person["records"])
    keys = {p["person_key"] for p in client.get("/api/privacy/person", params={"q": "gmail"}).json()}
    assert person["person_key"] not in keys
    assert client.post("/api/privacy/erase", json={"person_key": person["person_key"]}).status_code == 404


def test_regenerate_new_dataset(client):
    body = client.post("/api/dataset/regenerate", json={"seed": 11, "companies": 20, "noise": 0.5}).json()
    assert body["ok"] and body["dataset_seed"] == 11 and body["records"] > 50
    assert client.get("/api/health").json()["dataset_seed"] == 11


def test_shipped_dataset_is_3000_records_in_20_cities():
    import csv
    rows = list(csv.DictReader((BACKEND / "data" / "records.csv").open(encoding="utf-8")))
    truth = list(csv.DictReader((BACKEND / "data" / "truth.csv").open(encoding="utf-8")))
    assert len(rows) == 3000 and len(truth) == 3000
    assert len({r["district"] for r in rows}) == 20


def test_generator_exact_record_count_and_pins_match_districts():
    import generator
    from common import pin_district
    records, truth = generator.make_dataset(seed=10, noise=0.35, records_wanted=3000)
    assert len(records) == len(truth) == 3000
    city_pins = {p: c[3] for c in generator.CITIES for p in c[4]}
    assert all(pin_district(p)["district"] == d for p, d in city_pins.items())
    known = [r for r in records if r["pin"] in city_pins]
    agree = sum(city_pins[r["pin"]] == r["district"] for r in known)
    # A PIN typo can land on another real city's PIN (that is the intended mess),
    # but almost every PIN must sit in its record's district.
    assert agree / len(known) > 0.97
