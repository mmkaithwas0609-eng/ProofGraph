"""W1 - every planted false merge raises exactly one alert, and nothing else does."""
from __future__ import annotations

import asyncio
import json

import pytest

import generator
from ai import alerts
from api.routes_alerts import event_stream
from conftest import BACKEND


def _planted_accounts(store):
    company = {t["record_id"]: t["company_id"] for t in store.truth}
    return {case: {store.account_of[r] for r, c in company.items() if c in {x for x, _ in rows}}
            for case, (_, rows) in generator.PLANTED_CASES.items()}


def test_planted_cases_raise_exactly_one_alert_each(demo600_store):
    where = _planted_accounts(demo600_store)
    raised = [a["account_id"] for a in alerts.current(demo600_store)]
    for case, (is_false_merge, _) in generator.PLANTED_CASES.items():
        assert len(where[case]) == 1, f"{case} should be one account"
        assert raised.count(next(iter(where[case]))) == int(is_false_merge), case
    assert len(raised) == 3


def test_the_correct_dataset_raises_nothing(small_store):
    if small_store.metrics["proofgraph"]["fp"] == 0:
        assert alerts.current(small_store) == []


def test_split_removes_the_alert_and_the_false_merge(demo600_client):
    before = demo600_client.get("/api/metrics").json()["proofgraph"]
    assert before["fp"] == 5
    for alert in demo600_client.get("/api/v1/alerts").json()["alerts"]:
        out = demo600_client.post(f"/api/v1/alerts/{alert['id']}/resolve", json={"action": "split"}).json()
        assert out["ok"] and out["accounts_after"] == out["accounts_before"] + len(alert["groups"]) - 1
        assert alert["id"] not in [a["id"] for a in demo600_client.get("/api/v1/alerts").json()["alerts"]]
        assert demo600_client.post(f"/api/v1/alerts/{alert['id']}/resolve", json={"action": "split"}).status_code == 404
    after = demo600_client.get("/api/metrics").json()["proofgraph"]
    assert after["fp"] == 0 and after["tp"] == before["tp"]
    assert len(demo600_client.get("/api/v1/alerts").json()["history"]) == 3


def test_keep_closes_the_alert_and_changes_nothing(demo600_store):
    count = len(demo600_store.accounts)
    for alert in list(alerts.current(demo600_store)):
        alerts.resolve(demo600_store, alert["id"], "keep")
    assert alerts.current(demo600_store) == []
    assert len(demo600_store.accounts) == count


def test_alert_ids_and_times_survive_a_rebuild(demo600_store):
    first = [(a["id"], a["created_at"]) for a in alerts.current(demo600_store)]
    demo600_store.rebuild()
    assert [(a["id"], a["created_at"]) for a in alerts.current(demo600_store)] == first


def test_a_different_label_that_did_not_split_is_reported(demo600_store):
    # Two of a company's many records labelled "different": the others still hold them together.
    acc = max(demo600_store.accounts, key=lambda a: len(a["records"]))
    a, b = acc["records"][0]["record_id"], acc["records"][1]["record_id"]
    demo600_store.add_label(a, b, "different")
    assert demo600_store.account_of[a] == demo600_store.account_of[b]
    hits = [x for x in alerts.current(demo600_store) if x["trigger"] == "rep_label"]
    assert len(hits) == 1 and hits[0]["severity"] == "High" and hits[0]["record_ids"] == sorted((a, b))


def _upload(client, name, **data):
    with (BACKEND / "eval" / "samples" / name).open("rb") as f:
        return client.post("/api/v1/upload/live", files={"file": (name, f)}, data=data)


def test_live_upload_reports_rows_and_raises_alerts(demo600_client):
    reply = _upload(demo600_client, "live_demo_orders.csv", record_type="order")
    assert reply.status_code == 200
    out = reply.json()
    assert out["rows_skipped"] == 0
    assert out["after"]["records"] - out["before"]["records"] == 6
    assert (out["rows_matched"], out["accounts_created"]) == (4, 1)
    assert sorted(a["trigger"] for a in out["alerts_raised"]) == ["upload_join", "weak_link"]
    assert "9900055663" not in json.dumps(out["rows"])
    for alert in out["alerts_raised"]:       # splitting puts the older accounts back as they were
        assert demo600_client.post(f"/api/v1/alerts/{alert['id']}/resolve", json={"action": "split"}).status_code == 200
    assert len(demo600_client.get("/api/v1/alerts").json()["alerts"]) == 3


@pytest.mark.parametrize("name,kind", [("tally_sales_register.csv", None), ("indiamart_leads.csv", None), ("customers.xlsx", "gst")])
def test_the_three_samples_import_with_nothing_skipped(demo600_client, name, kind):
    out = _upload(demo600_client, name, **({"record_type": kind} if kind else {})).json()
    assert (out["rows_added"], out["rows_skipped"], out["alerts_raised"]) == (100, 0, [])


def test_samples_can_be_listed_and_downloaded(demo600_client):
    names = [s["file"] for s in demo600_client.get("/api/v1/upload/samples").json()]
    assert "live_demo_orders.csv" in names
    assert demo600_client.get("/api/v1/upload/samples/live_demo_orders.csv").content
    assert demo600_client.get("/api/v1/upload/samples/..%2Fbaseline.json").status_code == 404


def test_stream_sends_a_snapshot_then_each_new_alert(demo600_store):
    async def read():
        async def connected():
            return False
        events, stream = [], event_stream(demo600_store, connected, seconds=3)
        async for chunk in stream:
            events.append(chunk)
            if len(events) == 1:     # after the first snapshot, bring an alert into being
                acc = max(demo600_store.accounts, key=lambda a: len(a["records"]))
                demo600_store.add_label(acc["records"][0]["record_id"], acc["records"][1]["record_id"], "different")
            if len(events) == 3:
                break
        return events

    first, new, again = asyncio.run(read())
    assert "event: snapshot" in first and first.count("AL-") == 3
    assert new.startswith("event: alert") and "Labelled different" in new
    assert again.count('"id": "AL-') == 4


def test_resolve_rejects_an_unknown_action(demo600_client):
    alert = demo600_client.get("/api/v1/alerts").json()["alerts"][0]
    assert demo600_client.post(f"/api/v1/alerts/{alert['id']}/resolve", json={"action": "burn"}).status_code == 422


def test_reload_puts_the_demo_set_back(demo600_client):
    _upload(demo600_client, "live_demo_orders.csv", record_type="order")
    assert demo600_client.post("/api/v1/dataset/demo600").json() == {"records": 600, "accounts": 118, "alerts": 3, "review": 12}
