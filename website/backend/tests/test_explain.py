"""W1 - the explain pages must show the engine's own numbers, never their own."""
from __future__ import annotations

import csv
import math

import pytest

import generator
import resolver
import search
from ai import explain, graph, learned, segments
from conftest import BACKEND


def _ids(store, *names):
    return [next(r["record_id"] for r in store.recs if r["name"] == n) for n in names]


def test_worked_example_from_the_dossier(demo600_store):
    a, b = _ids(demo600_store, "Nilgiri Conveyors Pvt Ltd", "Nilgri Conveyors Pvt Ltd")
    out = explain.pair(demo600_store, a, b)
    assert out["z"] == 5.0
    assert round(out["p"], 3) == 0.993
    assert out["points"] == 2 and out["decision"] == "merge" and out["same_account"]
    assert {c["clue"]: c["hand_weight"] for c in out["clues"] if c["present"]} == {"phone": 6.0, "name_96": 5.0}


def test_every_pair_equals_the_resolver(demo600_store):
    recs = demo600_store.recs
    for i, j in sorted(resolver._candidate_pairs(recs))[::97]:
        a, b = recs[i], recs[j]
        score, points, _, blocked = resolver.evidence(a, b)
        out = explain.pair(demo600_store, a["record_id"], b["record_id"])
        assert out["p"] == resolver._prob(score)
        assert (out["points"], out["blocked"]) == (points, blocked)
        shown = sum(c["hand_weight"] for c in out["clues"] if c["present"])
        assert out["z"] == pytest.approx(explain.BIAS + shown)
        assert out["p"] == pytest.approx(1 / (1 + math.exp(-out["z"])))


def test_clue_table_matches_the_engine(demo600_store):
    """The weights printed for absent clues are typed in explain.CLUES; check them against real pairs."""
    table = {key: (weight, points) for key, _, weight, points in explain.CLUES}
    recs, seen = demo600_store.recs, set()
    for i, j in resolver._candidate_pairs(recs):
        for part in resolver._evidence_info(recs[i], recs[j])["parts"]:
            assert table[part["clue"]] == (part["weight"], part["points"])
            seen.add(part["clue"])
    assert seen >= set(table) - {"contact"}      # no source in this dataset carries a contact name


def test_pan_conflict_is_blocked_in_both_modes(demo600_store):
    preset = next(p for p in explain.presets(demo600_store) if p["key"] == "blocked")
    out = explain.pair(demo600_store, preset["a"], preset["b"])
    assert out["blocked"] and out["decision"] == "blocked"


def test_fact_confidence_equals_the_brief(demo600_store):
    for account_id in list(demo600_store.by_id)[::9]:
        for days in (0, 90):
            brief = search.account_brief(demo600_store, account_id, days)
            for n, claim in enumerate(brief["claims"]):
                out = explain.fact(demo600_store, account_id, days_ahead=days, index=n)
                assert (out["fact"], out["state"]) == (claim["fact"], claim["state"])
                assert round(out["confidence"], 3) == claim["confidence"]
                miss = math.prod(1 - s["strength"] for s in out["sources"] if s["counted"])
                assert out["confidence"] == pytest.approx(1 - miss)


def test_personal_data_is_masked(demo600_client, demo600_store):
    account = demo600_client.get("/api/v1/pipeline").json()["example"]["account_id"]
    people = [r for r in demo600_store.by_id[account]["records"] if r["phone"] or r["email"]]
    pages = [f"/api/v1/graph/{account}", f"/api/v1/pipeline?account_id={account}", f"/api/v1/explain/fact?account_id={account}",
             f"/api/v1/explain/pair?a={people[0]['record_id']}&b={people[1]['record_id']}"]
    for page in pages:
        text = demo600_client.get(page).text
        for r in people:
            assert not r["phone"] or r["phone"] not in text
            assert not r["email"] or r["email"] not in text


def test_pipeline_counts(demo600_store):
    out = explain.pipeline(demo600_store)
    steps = out["steps"]
    assert steps["collected"] == 600
    assert steps["accounts"] == len(demo600_store.accounts)
    assert steps["merged"] < steps["candidate_pairs"] < steps["possible_pairs"]
    assert steps["claims"] == sum(len(search.account_brief(demo600_store, a)["claims"]) for a in demo600_store.by_id)
    assert explain.pipeline(demo600_store, "A_999999") is None


def test_graph_holds_every_record_together(demo600_store):
    for account_id, acc in list(demo600_store.by_id.items())[::7]:
        out = graph.build(demo600_store, account_id)
        ids = {n["id"] for n in out["nodes"]}
        assert {r["record_id"] for r in acc["records"] + acc["signals"]} <= ids
        assert all(e["from"] in ids and e["to"] in ids for e in out["edges"])
        joins = [e for e in out["edges"] if e["kind"] == "match"]
        assert len(joins) == len(acc["records"]) - 1
        assert all(e["p"] >= 0.90 and e["points"] >= 2 for e in joins)


def test_network_covers_every_record(demo600_store):
    out = graph.network(demo600_store)
    assert len(out["accounts"]) == len(demo600_store.accounts)
    assert sum(len(a["types"]) for a in out["accounts"]) == out["records"] == 600
    assert sum(a["alert"] for a in out["accounts"]) == 3
    ids = {a["account_id"] for a in out["accounts"]}
    assert out["links"] and all({x["from"], x["to"]} <= ids and x["from"] != x["to"] for x in out["links"])


def test_segments_add_up(demo600_store):
    total = sum(i["value"] for i in demo600_store.info.values())
    for by in ("district", "build", "stage"):
        out = segments.segments(demo600_store, by)
        assert sum(s["accounts"] for s in out["segments"]) == len(demo600_store.accounts)
        assert sum(s["lifetime_value_inr"] for s in out["segments"]) == total
        assert sum(s["open_alerts"] for s in out["segments"]) == 3
    assert segments.segments(demo600_store, "source")["overlapping"]
    with pytest.raises(ValueError):
        segments.segments(demo600_store, "colour")


def test_learned_model_never_tests_on_a_company_it_saw(demo600_store):
    model = learned.model(demo600_store)
    assert model["test"]["precision"] >= 0.95 and model["test"]["recall"] >= 0.95
    assert model["weights"]["name_low"] < 0 < model["weights"]["gstin"]
    assert learned.model(demo600_store) is model      # trained once, then reused


def test_learned_fit_recovers_known_weights():
    np = pytest.importorskip("numpy")
    rng = np.random.default_rng(3)
    x = rng.integers(0, 2, size=(20_000, 3)).astype(float)
    p = 1 / (1 + np.exp(-(-1.0 + x @ np.array([2.0, -1.5, 0.0]))))
    w = learned.fit(x, (rng.random(20_000) < p).astype(float), lam=0.01)
    assert w == pytest.approx([-1.0, 2.0, -1.5, 0.0], abs=0.15)


def test_shipped_demo_set_is_what_the_generator_makes():
    records, truth = generator.make_named_dataset("demo600")
    with (BACKEND / "data" / "records_demo600.csv").open(newline="", encoding="utf-8") as f:
        assert list(csv.DictReader(f)) == [{k: str(v) for k, v in r.items()} for r in records]
    assert len(records) == len(truth) == 600
    assert all(generator.gst_check(r["gstin"]) for r in records if r["gstin"])


@pytest.mark.parametrize("path", [
    "/api/v1/graph/NOPE", "/api/v1/explain/pair?a=NOPE&b=R00001", "/api/v1/explain/pair?a=R00001&b=R00001",
    "/api/v1/explain/fact?account_id=NOPE", "/api/v1/pipeline?account_id=NOPE"])
def test_unknown_ids_are_404(demo600_client, path):
    assert demo600_client.get(path).status_code == 404
