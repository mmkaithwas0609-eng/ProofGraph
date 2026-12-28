"""Feature extraction for candidate ProofGraph record pairs.

The output schema is intentionally stable: the same ordered feature names are
used by model training and inference. Missing identifiers produce zero-valued
match features rather than accidental matches.
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Any, Mapping

from rapidfuzz.distance import JaroWinkler

from common import normalise_name, pan_of


FEATURE_NAMES = (
    "gstin_match",
    "pan_match",
    "phone_match",
    "email_domain_match",
    "name_similarity",
    "pin_match",
    "age_difference_days",
)


def _value(record: Mapping[str, Any], *keys: str) -> str:
    """Return the first non-empty string among possible schema aliases."""
    for key in keys:
        value = record.get(key)
        if value is not None:
            result = str(value).strip()
            if result:
                return result
    return ""


def _normalised_identifier(value: str) -> str:
    return "".join(value.upper().split())


def _normalised_phone(value: str) -> str:
    digits = "".join(ch for ch in value if ch.isdigit())
    # Treat the common Indian +91 prefix as equivalent to a 10-digit number.
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    return digits


def _record_pan(record: Mapping[str, Any]) -> str:
    explicit = _normalised_identifier(_value(record, "pan"))
    if explicit:
        return explicit
    gstin = _normalised_identifier(_value(record, "gstin"))
    return pan_of(gstin) or ""


def _parse_date(record: Mapping[str, Any]) -> date | None:
    """Read the current dataset's interaction_date or a days_ago fallback."""
    raw = _value(record, "interaction_date", "date")
    if raw:
        try:
            return datetime.fromisoformat(raw[:10]).date()
        except ValueError:
            pass

    days_ago = record.get("days_ago")
    if days_ago is not None:
        try:
            return date.today().fromordinal(date.today().toordinal() - max(0, int(days_ago)))
        except (TypeError, ValueError, OverflowError):
            return None
    return None


def _age_difference_days(a: Mapping[str, Any], b: Mapping[str, Any]) -> float:
    da, db = _parse_date(a), _parse_date(b)
    if da is None or db is None:
        return -1.0  # explicit missing-value sentinel, stable for model training
    return float(abs((da - db).days))


def extract_pair_features(
    record_a: Mapping[str, Any],
    record_b: Mapping[str, Any],
) -> dict[str, float]:
    """Convert two records into a deterministic numerical feature dictionary.

    Feature values:
      * identifier matches and PIN match: 0.0 or 1.0
      * name_similarity: Jaro-Winkler similarity in [0.0, 1.0]
      * age_difference_days: absolute difference, or -1.0 when unavailable

    A missing value never counts as a match.
    """
    gstin_a = _normalised_identifier(_value(record_a, "gstin"))
    gstin_b = _normalised_identifier(_value(record_b, "gstin"))
    pan_a, pan_b = _record_pan(record_a), _record_pan(record_b)
    phone_a = _normalised_phone(_value(record_a, "phone"))
    phone_b = _normalised_phone(_value(record_b, "phone"))
    domain_a = _value(record_a, "email_domain").lower().lstrip("@")
    domain_b = _value(record_b, "email_domain").lower().lstrip("@")

    # Derive a domain from email when email_domain is not populated.
    if not domain_a:
        email = _value(record_a, "email").lower()
        domain_a = email.rsplit("@", 1)[1] if "@" in email else ""
    if not domain_b:
        email = _value(record_b, "email").lower()
        domain_b = email.rsplit("@", 1)[1] if "@" in email else ""

    name_a = normalise_name(_value(record_a, "company_name", "name"))
    name_b = normalise_name(_value(record_b, "company_name", "name"))
    if name_a and name_b:
        name_similarity = float(JaroWinkler.normalized_similarity(name_a, name_b))
    else:
        name_similarity = 0.0

    pin_a = "".join(ch for ch in _value(record_a, "pin", "pincode") if ch.isdigit())
    pin_b = "".join(ch for ch in _value(record_b, "pin", "pincode") if ch.isdigit())

    return {
        "gstin_match": float(bool(gstin_a and gstin_b and gstin_a == gstin_b)),
        "pan_match": float(bool(pan_a and pan_b and pan_a == pan_b)),
        "phone_match": float(bool(phone_a and phone_b and phone_a == phone_b)),
        "email_domain_match": float(bool(domain_a and domain_b and domain_a == domain_b)),
        "name_similarity": round(name_similarity, 6),
        "pin_match": float(bool(pin_a and pin_b and pin_a == pin_b)),
        "age_difference_days": _age_difference_days(record_a, record_b),
    }


def feature_vector(
    record_a: Mapping[str, Any],
    record_b: Mapping[str, Any],
) -> list[float]:
    """Return features in FEATURE_NAMES order for scikit-learn."""
    features = extract_pair_features(record_a, record_b)
    return [features[name] for name in FEATURE_NAMES]
