"""Tests for backend/claims.py — confidence, claims, gaps, stages."""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from claims import build_claims, build_gap, confidence, stage


# ---------------------------------------------------------------- confidence

def test_single_source_confidence_is_reliability_times_freshness():
    source = {"record_id": "r1", "type": "order", "days_ago": 30, "origin_id": "o1"}
    expected = 0.95 * 0.5 ** (30 / 180)
    assert math.isclose(confidence([source]), expected)


def test_two_origins_beat_one():
    a = {"record_id": "r1", "type": "order", "days_ago": 30, "origin_id": "o1"}
    b = {"record_id": "r2", "type": "gst", "days_ago": 10, "origin_id": "o2"}
    one, two = confidence([a]), confidence([a, b])
    assert two > one


def test_same_origin_counts_once():
    tender = {"record_id": "t1", "type": "tender", "days_ago": 2, "origin_id": "o1"}
    mirror = {"record_id": "t2", "type": "tender", "days_ago": 5, "origin_id": "o1"}
    assert math.isclose(confidence([tender, mirror]), 0.75 * 0.5 ** (2 / 30))
    assert confidence([]) == 0.0


def test_four_states():
    confirmed = [
        {"record_id": "a", "type": "order", "days_ago": 10, "origin_id": "o1"},
        {"record_id": "b", "type": "gst", "days_ago": 5, "origin_id": "o2"},
    ]
    probable = [{"record_id": "c", "type": "enquiry", "days_ago": 30, "origin_id": "o3"}]
    unknown_ = [{"record_id": "d", "type": "session", "days_ago": 10, "origin_id": "o4"}]
    stale = [{"record_id": "e", "type": "session", "days_ago": 20, "origin_id": "o5"}]

    assert confidence(confirmed) >= 0.85
    assert 0.50 <= confidence(probable) < 0.85
    assert confidence(unknown_) < 0.50

    account_for = lambda sources, **kw: {
        "records": [
            {"record_id": r["record_id"], "type": r["type"], "days_ago": r["days_ago"],
             "origin_id": r["origin_id"], "name": "Acme Robotics", "gstin": "29AAACA1234B1Z5"}
            for r in sources
        ],
        "signals": [],
    }
    states = {}
    for name, sources in (
        ("Confirmed", confirmed), ("Probable", probable),
        ("Unknown", unknown_), ("Stale", stale),
    ):
        claims = build_claims(account_for(sources))
        states[name] = {c["state"] for c in claims}
        assert "Confirmed" in states[name] or "Probable" in states[name] or \
            "Unknown" in states[name] or "Stale" in states[name], name

    # the phone claim is the one with a non-stale, known source above
    assert "Confirmed" in states["Confirmed"]
    assert "Probable" in states["Probable"]
    assert "Unknown" in states["Unknown"]
    assert "Stale" in states["Stale"]


# ------------------------------------------------------------------- claims

def rec(rid, **kw):
    r = {"record_id": rid}
    r.update(kw)
    return r


def account(records, signals=None, legal_name="Acme Robotics"):
    return {
        "account_id": "A_001",
        "legal_name": legal_name,
        "record_ids": [r["record_id"] for r in records],
        "records": records,
        "signals": signals or [],
    }


def test_claim_contract_keys():
    acc = account(
        [
            rec("g1", type="gst", name="Acme Robotics", gstin="29AAACA1234B1Z5",
                pin="560058", phone="+91 98450 11111", email="ops@acme.com",
                contact="R Kumar", days_ago=10, origin_id="o1"),
        ],
        signals=[rec("s1", type="session", name="Acme Robotics", days_ago=2,
                     origin_id="o2", logged_in=True)],
    )
    claims = build_claims(acc)
    assert claims
    for claim in claims:
        assert set(claim) == {
            "fact", "value", "state", "confidence", "last_seen_days",
            "origins", "pii", "sources",
        }
        assert claim["state"] in ("Confirmed", "Probable", "Unknown", "Stale")
        assert claim["sources"]
        for source in claim["sources"]:
            assert set(source) == {
                "record_id", "type", "days_ago", "reliability", "freshness",
            }
        if claim["fact"] in ("Phone", "Email", "Contact person"):
            assert claim["pii"] is True
        else:
            assert claim["pii"] is False

    facts = {c["fact"]: c for c in claims}
    assert facts["GSTIN"]["value"] == "29AAACA1234B1Z5 (Karnataka)"
    assert facts["PIN/district"]["value"].startswith("560058 (Bengaluru Urban")
    assert facts["Phone"]["value"] == "9845011111"
    assert facts["Email"]["value"] == "ops@acme.com"
    assert facts["Contact person"]["value"] == "r kumar"
    assert build_claims({}) == []
    assert build_claims({"records": [], "signals": []}) == []


def test_signal_only_claim_is_probable_not_confirmed():
    acc = account(
        [],
        signals=[rec("t1", type="tender", name="Acme Robotics",
                     phone="9845011111", days_ago=1, origin_id="o1")],
    )
    claims = build_claims(acc)
    assert claims, "a tender's phone is still evidence"
    for claim in claims:
        assert claim["state"] == "Probable"


# ---------------------------------------------------------------------- gaps

def test_build_gap_picks_drone_build():
    acc = account(
        [rec("o1", type="order", name="Acme Robotics",
             items=["Frame", "Motors", "ESCs"], days_ago=20, origin_id="o1")],
        signals=[rec("s1", type="session", name="Acme Robotics",
                     items=["Flight controller"], days_ago=3, origin_id="o2")],
        legal_name="Acme Robotics",
    )
    gap = build_gap(acc)
    assert gap["build"] == "Drone build"
    assert gap["items"][0] == "Flight controller"  # browsed missing part first
    assert "Flight controller" in gap["reason"]
    assert gap["timing"] is None
    assert "Frame, Motors and ESCs" in gap["reason"]


def test_build_gap_no_orders():
    acc = account([rec("e1", type="enquiry", name="Acme Robotics", days_ago=5)])
    gap = build_gap(acc)
    assert gap["build"] is None
    assert gap["items"] == []
    assert "nothing to compare" in gap["reason"]


def test_institution_gets_budget_timing():
    acc = account(
        [rec("o1", type="order", name="x", items=["Frame"], days_ago=20)],
        legal_name="Greenwood School of Robotics",
    )
    assert build_gap(acc)["timing"] == "Budget cycle: pitch in Feb-Mar"
    assert stage(account([rec("o1", type="order", name="x", days_ago=200)])) == "Repeat due"


# -------------------------------------------------------------------- stages

def test_all_five_stages_and_priority():
    assert stage(account([rec("t1", type="tender", days_ago=20)])) == "Tendering"
    assert stage(account([rec("s1", type="session", days_ago=3)])) == "Evaluating"
    assert stage(account([rec("s1", type="session", days_ago=3, logged_in=False)])) == "Evaluating"
    assert stage(account([rec("o1", type="order", days_ago=20)])) == "Active buyer"
    assert stage(account([rec("o1", type="order", days_ago=200)])) == "Repeat due"
    assert stage(account([rec("e1", type="enquiry", days_ago=20)])) == "Prospect"

    # priority: a tender in the window beats newer session and order activity
    mixed = account(
        [
            rec("t1", type="tender", days_ago=44),
            rec("s1", type="session", days_ago=1),
            rec("o1", type="order", days_ago=1),
        ]
    )
    assert stage(mixed) == "Tendering"
    # and an Evaluating session beats a newer order
    assert stage(account([rec("s1", type="session", days_ago=9),
                          rec("o1", type="order", days_ago=5)])) == "Evaluating"
    # an in-window order beats the older-order fallback
    assert stage(account([rec("o1", type="order", days_ago=39),
                          rec("o2", type="order", days_ago=200)])) == "Active buyer"
    assert stage({}) == "Prospect"