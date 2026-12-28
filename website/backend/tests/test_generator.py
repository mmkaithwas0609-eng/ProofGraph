import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from generator import gst_check, make_dataset


def test_seed_7_generates_300_to_500_records_and_complete_truth():
    records, truth = make_dataset(seed=7, companies=60, noise=0.25)
    assert 300 <= len(records) <= 500
    assert len(records) == len(truth)
    assert len({r["record_id"] for r in records}) == len(records)
    assert len({t["record_id"] for t in truth}) == len(truth)
    assert {r["record_id"] for r in records} == {t["record_id"] for t in truth}
    assert len({t["company_id"] for t in truth}) == 84


def test_all_nonempty_gstins_pass_local_checksum_validation():
    records, _ = make_dataset(seed=7, companies=60, noise=0.25)
    gstins = [r["gstin"] for r in records if r["gstin"]]
    assert gstins
    assert all(gst_check(value) for value in gstins)


def test_six_sister_pairs_have_shared_phone_but_distinct_pan_and_gstin():
    records, truth = make_dataset(seed=7, companies=60, noise=0.25)
    record_to_company = {r["record_id"]: r["company_id"] for r in truth}

    by_company = defaultdict(list)
    for record in records:
        by_company[record_to_company[record["record_id"]]].append(record)

    for pair_index in range(1, 13, 2):
        company_a = f"C{pair_index:03d}"
        company_b = f"C{pair_index + 1:03d}"
        phones_a = {r["phone"] for r in by_company[company_a] if r["phone"]}
        phones_b = {r["phone"] for r in by_company[company_b] if r["phone"]}
        assert phones_a & phones_b

        pans_a = {r["gstin"][2:12] for r in by_company[company_a] if r["gstin"]}
        pans_b = {r["gstin"][2:12] for r in by_company[company_b] if r["gstin"]}
        assert pans_a.isdisjoint(pans_b)


def test_branch_gstin_records_have_matching_state_code_and_are_generated():
    records, truth = make_dataset(seed=7, companies=60, noise=0.25)
    gst_records = [r for r in records if r["record_type"] == "gst" and r["gstin"]]
    assert gst_records
    from generator import INDIAN_STATES
    state_code_by_name = {state: code for code, state, _ in INDIAN_STATES}
    for row in gst_records:
        # State code in each GSTIN must agree with the GST record's state.
        assert row["gstin"][:2] == state_code_by_name[row["state"]]

    record_to_company = {r["record_id"]: r["company_id"] for r in truth}
    gst_state_codes = defaultdict(set)
    for row in gst_records:
        gst_state_codes[record_to_company[row["record_id"]]].add(row["gstin"][:2])
    companies_with_other_state_branch = sum(len(codes) > 1 for codes in gst_state_codes.values())
    # 25% branch probability across 60 customer companies; fixed seed should yield several.
    assert companies_with_other_state_branch >= 8


def test_shared_office_ips_exist_but_not_every_company_shares_one_ip():
    records, truth = make_dataset(seed=7, companies=60, noise=0.25)
    record_to_company = {r["record_id"]: r["company_id"] for r in truth}
    ip_companies = defaultdict(set)
    for row in records:
        if row["ip_address"]:
            ip_companies[row["ip_address"]].add(record_to_company[row["record_id"]])
    cross_company_ip_groups = [ids for ids in ip_companies.values() if len(ids) > 1]
    assert cross_company_ip_groups
    assert sum(len(ids) for ids in cross_company_ip_groups) < len(set(record_to_company.values()))


def test_generation_is_reproducible_for_same_seed():
    records_a, truth_a = make_dataset(seed=7, companies=60, noise=0.25)
    records_b, truth_b = make_dataset(seed=7, companies=60, noise=0.25)
    assert records_a == records_b
    assert truth_a == truth_b
