"""Hybrid search, priority list (checked first) and merge trace."""
from __future__ import annotations

import rep


def test_find_uses_keyword_semantic_and_vector_and_is_fast(small_client, small_store):
    acc = max(small_store.accounts, key=lambda a: len(a["records"]))
    name = acc["legal_name"]
    r = small_client.get("/api/v1/find", params={"q": name}).json()
    assert r["results"][0]["account_id"] == acc["account_id"]
    assert set(r["results"][0]["signals"]) == {"keyword", "semantic", "vector"}
    assert r["weights"] == {"keyword": 0.45, "semantic": 0.25, "vector": 0.30}
    assert r["took_ms"] < 500


def test_find_survives_typos_and_matches_identifiers(small_client, small_store):
    acc = next(a for a in small_store.accounts if len(a["legal_name"].split()[0]) >= 5 and a["records"])
    first = acc["legal_name"].split()[0]
    typo = first[:2] + first[3:]           # drop one letter
    r = small_client.get("/api/v1/find", params={"q": typo}).json()
    assert acc["account_id"] in [x["account_id"] for x in r["results"]]
    rec = next((x for a in small_store.accounts for x in a["records"] if x["gstin"]), None)
    if rec:
        hit = small_client.get("/api/v1/find", params={"q": rec["gstin"]}).json()["results"][0]
        assert hit["matched_on"] == "GSTIN" and hit["signals"]["keyword"] == 1.0


def test_priority_ranks_recent_important_customers_and_checks_them_first(small_client):
    r = small_client.get("/api/v1/priority").json()
    accs = r["accounts"]
    assert accs and [a["priority"] for a in accs] == sorted((a["priority"] for a in accs), reverse=True)
    f = r["formula"]
    assert (f["importance"], f["recency"], f["intent"]) == (0.45, 0.40, 0.15)
    top = accs[0]
    expected = 100 * (0.45 * top["parts"]["importance"] + 0.40 * top["parts"]["recency"] + 0.15 * top["parts"]["intent"])
    assert abs(top["priority"] - expected) < 0.2
    checked = [a for a in accs if a["merge"]]
    assert len(checked) == r["checked_first"] == min(rep.CHECK_FIRST, len(accs))
    assert all(a["merge"]["state"] in ("safe", "check", "false_merge") for a in checked)
    # the second call is served from the cache until the data changes
    assert small_client.get("/api/v1/priority").json()["cached"] is True


def test_priority_flags_false_merges_that_alerts_also_report(small_client):
    pr = small_client.get("/api/v1/priority", params={"limit": 100}).json()["accounts"]
    open_ids = {a["id"] for a in small_client.get("/api/v1/alerts").json()["alerts"]}
    for a in pr:
        if a["merge"] and a["merge"]["state"] == "false_merge":
            assert a["merge"]["alert_id"] in open_ids


def test_merge_trace_lists_every_merged_row_with_the_clue_that_joined_it(small_client, small_store):
    acc = max(small_store.accounts, key=lambda a: len(a["records"]))
    t = small_client.get(f"/api/v1/account/{acc['account_id']}/merge").json()
    ids = [r["record_id"] for r in t["rows"]]
    assert sorted(ids) == sorted(r["record_id"] for r in acc["records"])
    assert t["rows"][0]["joined_to"] is None
    for step in t["rows"][1:]:
        assert step["joined_to"] in ids[: step["step"] - 1]
        assert step["how"]
    assert small_client.get("/api/v1/account/NOPE/merge").status_code == 404


def _import(client, name, **data):
    from pathlib import Path
    path = Path(__file__).resolve().parents[1] / "eval" / "samples" / name
    with path.open("rb") as f:
        return client.post("/api/v1/import", files={"file": (name, f)}, data=data).json()


def test_upload_analysis_shows_each_row_its_customer_priority_and_merge_check(demo600_client):
    out = _import(demo600_client, "live_demo_orders.csv", record_type="order")
    a = demo600_client.get(f"/api/v1/imports/{out['import_id']}/analysis").json()
    assert a["summary"]["rows"] == out["rows_added"] == 6
    assert [r["line"] for r in a["rows"]] == sorted(r["line"] for r in a["rows"])
    joined = [r for r in a["rows"] if r["result"] == "Joined existing customer"]
    assert joined and all(r["joined_by"] for r in joined)
    assert all(r["priority"] is not None and r["rank"] >= 1 for r in a["rows"])
    # touched customers are checked in priority order, most important first
    ranks = [c["rank"] for c in sorted(a["customers"], key=lambda c: c["merge"]["order"])]
    assert ranks == sorted(ranks)
    # this file is built to cause two false merges; the analysis finds them
    assert a["summary"]["false_merges"] == 2
    open_ids = {x["id"] for x in demo600_client.get("/api/v1/alerts").json()["alerts"]}
    assert {c["merge"]["alert_id"] for c in a["customers"] if c["merge"]["state"] == "false_merge"} <= open_ids


def test_upload_analysis_downloads_as_csv_and_excel(demo600_client):
    import io

    from openpyxl import load_workbook
    out = _import(demo600_client, "live_demo_orders.csv", record_type="order")
    base = f"/api/v1/imports/{out['import_id']}/analysis"
    csv_reply = demo600_client.get(base + ".csv")
    assert csv_reply.status_code == 200 and "attachment" in csv_reply.headers["content-disposition"]
    lines = csv_reply.content.decode("utf-8-sig").splitlines()
    assert lines[0].startswith("Line in file,Row id,Company name in file") and len(lines) == 7
    wb = load_workbook(io.BytesIO(demo600_client.get(base + ".xlsx").content))
    assert wb.sheetnames == ["Rows", "Customers"] and wb["Rows"].max_row == 7
    assert demo600_client.get("/api/v1/imports/IMP-9999/analysis").status_code == 404
