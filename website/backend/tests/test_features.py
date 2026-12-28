"""Tests for M2 pair feature extraction."""
from ai.features import FEATURE_NAMES, extract_pair_features, feature_vector


def test_exact_identifiers_and_name_features():
    a = {
        "company_name": "Sri Lakshmi Electronics Pvt Ltd",
        "gstin": "29ABCDE1234F1Z5",
        "phone": "+91 98765 43210",
        "email": "sales@example.in",
        "pin": "560002",
        "interaction_date": "2026-12-01",
    }
    b = {
        "company_name": "Shree Lakshmi Electronics",
        "gstin": "29ABCDE1234F1Z5",
        "phone": "9876543210",
        "email_domain": "example.in",
        "pin": "560002",
        "interaction_date": "2026-12-10",
    }
    result = extract_pair_features(a, b)
    assert result["gstin_match"] == 1.0
    assert result["pan_match"] == 1.0
    assert result["phone_match"] == 1.0
    assert result["email_domain_match"] == 1.0
    assert result["name_similarity"] > 0.8
    assert result["pin_match"] == 1.0
    assert result["age_difference_days"] == 9.0


def test_missing_values_never_match():
    a = {"company_name": "", "gstin": "", "phone": "", "email": "", "pin": ""}
    b = {"company_name": "", "gstin": "", "phone": "", "email": "", "pin": ""}
    result = extract_pair_features(a, b)
    for key in ("gstin_match", "pan_match", "phone_match",
                "email_domain_match", "name_similarity", "pin_match"):
        assert result[key] == 0.0
    assert result["age_difference_days"] == -1.0


def test_pan_is_derived_from_gstin_when_missing():
    a = {"gstin": "29ABCDE1234F1Z5"}
    b = {"pan": "ABCDE1234F"}
    assert extract_pair_features(a, b)["pan_match"] == 1.0


def test_feature_vector_has_stable_order_and_length():
    a = {"company_name": "Acme Robotics"}
    b = {"company_name": "Acme Robotics"}
    values = feature_vector(a, b)
    assert len(values) == len(FEATURE_NAMES)
    assert values[4] == 1.0
