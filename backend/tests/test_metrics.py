import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from metrics import evaluate, false_merge_rate, match_rate, naive_resolve
from generator import make_dataset


def sample_data():
    records = [
        {"record_id": "R1", "record_type": "order", "company_name": "Acme Robotics Pvt Ltd",
         "gstin": "GST-A", "pan": "PAN-A", "phone": "9000000001", "email": "accounts@acme.in",
         "email_domain": "acme.in", "ip_address": "10.0.0.1", "pin": "560001"},
        {"record_id": "R2", "record_type": "gst", "company_name": "Acme Robotics Private Limited",
         "gstin": "GST-A", "pan": "PAN-A", "phone": "9000000001", "email": "accounts@acme.in",
         "email_domain": "acme.in", "ip_address": "10.0.0.1", "pin": "560001"},
        {"record_id": "R3", "record_type": "order", "company_name": "Other Systems LLP",
         "gstin": "GST-B", "pan": "PAN-B", "phone": "9000000002", "email": "sales@other.in",
         "email_domain": "other.in", "ip_address": "10.0.0.2", "pin": "560002"},
        {"record_id": "R4", "record_type": "tender", "company_name": "Acme Robotics",
         "gstin": "", "pan": "", "phone": "", "email": "", "email_domain": "",
         "ip_address": "", "pin": ""},
    ]
    truth = [
        {"record_id": "R1", "company_id": "C1"},
        {"record_id": "R2", "company_id": "C1"},
        {"record_id": "R3", "company_id": "C2"},
        {"record_id": "R4", "company_id": "C1"},
    ]
    return records, truth


def test_perfect_predictions():
    records, truth = sample_data()
    result = evaluate(records, truth, {"R1": "A", "R2": "A", "R3": "B"})
    assert result["tp"] == 1
    assert result["fp"] == 0
    assert result["fn"] == 0
    assert result["match_rate"] == 1.0
    assert result["false_merge_rate"] == 0.0


def test_wrong_merge_and_missed_pair():
    records, truth = sample_data()
    result = evaluate(records, truth, {"R1": "A", "R2": "B", "R3": "A"})
    assert result["fp"] == 1
    assert result["fn"] == 1
    assert {e["kind"] for e in result["errors"]} == {"wrong_merge", "missed"}
    assert result["tp"] + result["fp"] + result["fn"] + result["tn"] == result["total_pairs"]


def test_signal_records_excluded_by_default():
    records, truth = sample_data()
    result = evaluate(records, truth, {"R1": "A", "R2": "A", "R3": "B"})
    assert result["identity_records"] == 3


def test_naive_resolver_uses_exact_email_not_shared_domain():
    records, _ = sample_data()
    records[0]["email"] = "one@acme.in"
    records[1]["email"] = "two@acme.in"
    predictions = naive_resolve(records)
    # They still merge here due to same GSTIN/phone/IP, so isolate those signals.
    records[0].update(gstin="A", phone="1", ip_address="1", company_name="First Company", email="same@domain.in")
    records[1].update(gstin="B", phone="2", ip_address="2", company_name="Second Company", email="other@domain.in")
    records[2].update(gstin="C", phone="3", ip_address="3", company_name="Third Company", email="third@domain.in")
    predictions = naive_resolve(records)
    assert predictions["R1"] != predictions["R2"]


def test_naive_resolver_merges_exact_shared_email():
    records, _ = sample_data()
    records[0].update(gstin="A", phone="1", ip_address="1", company_name="First Company", email="shared@domain.in")
    records[1].update(gstin="B", phone="2", ip_address="2", company_name="Second Company", email="shared@domain.in")
    predictions = naive_resolve(records)
    assert predictions["R1"] == predictions["R2"]


def test_naive_resolver_returns_identity_records_only():
    records, _ = sample_data()
    predicted = naive_resolve(records)
    assert set(predicted) == {"R1", "R2", "R3"}


def test_metric_wrapper_functions_match_evaluate_result():
    records, truth = sample_data()
    predictions = {"R1": "A", "R2": "A", "R3": "B"}
    result = evaluate(records, truth, predictions)
    assert match_rate(records, truth, predictions) == result["match_rate"]
    assert false_merge_rate(records, truth, predictions) == result["false_merge_rate"]


def test_full_seed7_naive_metrics_are_reproducible():
    records, truth = make_dataset(seed=7, companies=60, noise=0.25)
    predictions_a = naive_resolve(records)
    predictions_b = naive_resolve(records)
    result_a = evaluate(records, truth, predictions_a)
    result_b = evaluate(records, truth, predictions_b)
    assert result_a == result_b


def test_missing_prediction_is_rejected():
    records, truth = sample_data()
    try:
        evaluate(records, truth, {"R1": "A"})
    except ValueError as exc:
        assert "missing" in str(exc).lower()
    else:
        raise AssertionError("Missing prediction should raise ValueError")
