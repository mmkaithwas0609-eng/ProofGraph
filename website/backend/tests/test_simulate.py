"""W1 - the simulator uses the real engine, and its switches do what they say."""
from __future__ import annotations

import pytest

import resolver
from ai import simulate


def _run(client, **settings):
    reply = client.post("/api/v1/simulate", json=settings)
    assert reply.status_code == 200, reply.text
    return reply.json()


def test_default_settings_equal_the_plain_resolver():
    rows, _ = simulate._dataset(7, 24, 0.35, 0.3, [])
    recs = simulate._records(rows, True)
    settings = dict(pan_linking=True, normalise=True, merge_threshold=0.9, probable_threshold=0.5, guard=True)
    assert simulate._resolve(recs, {}, settings) == resolver.resolve(recs, {})


def test_same_settings_same_result(demo600_client):
    assert _run(demo600_client) == _run(demo600_client)


def test_switching_the_guard_off_causes_false_merges(demo600_client):
    on, off = _run(demo600_client), _run(demo600_client, guard=False)
    assert on["ours"]["false_merge_rate"] <= 0.01
    assert off["ours"]["false_merge_rate"] > 0.1
    assert off["mistakes"]["wrong_merge"]


def test_live_events_join_a_customer(demo600_client):
    plain = _run(demo600_client)
    out = _run(demo600_client, events=["order", "session", "tender"])
    assert out["records"] == plain["records"] + 3
    assert out["last_event"]["kind"] == "tender" and out["last_event"]["account_id"]


def test_labels_change_the_result(demo600_client):
    pair = _run(demo600_client, noise=0.6)["review"][0]
    ids = [pair["a"]["record_id"], pair["b"]["record_id"]]
    after = _run(demo600_client, noise=0.6, labels=[[*ids, "same"]])
    assert ids not in [[q["a"]["record_id"], q["b"]["record_id"]] for q in after["review"]]


def test_freshness_moves_time_forward(demo600_client):
    now, later = _run(demo600_client), _run(demo600_client, days_ahead=365)
    total = lambda out: sum(c["confidence"] for a in out["clusters"] for c in a["claims"])
    assert total(later) < total(now)


def test_benchmark_beats_naive(demo600_client):
    out = demo600_client.post("/api/v1/simulate/benchmark", json={}).json()
    assert len(out["runs"]) == 15
    assert out["ours"]["false_merge_rate"] <= 0.01 < out["naive"]["false_merge_rate"]


def test_nothing_is_stored(demo600_client, demo600_store):
    before = demo600_store.revision
    _run(demo600_client, events=["order"])
    assert demo600_store.revision == before and len(demo600_store.rows) == 600


@pytest.mark.parametrize("bad", [{"companies": 5}, {"noise": 2}, {"events": ["bomb"]}, {"merge_threshold": 0}])
def test_bad_settings_are_refused(demo600_client, bad):
    assert demo600_client.post("/api/v1/simulate", json=bad).status_code == 422
