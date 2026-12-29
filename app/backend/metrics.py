"""
ProofGraph - M1 accuracy metrics

Evaluates predicted record clusters against truth.csv.

Expected inputs:
    records: list[dict] from records.csv
    truth:   list[dict] from truth.csv, with record_id and company_id

The functions accept predicted labels as either:
    - dict: {record_id: predicted_account_id}
    - list[dict]: [{"record_id": "...", "company_id": "predicted cluster"}, ...]

Only identity records are scored by default. Tenders and job posts are
signals, not identity records. Anonymous web-session handling is not
represented explicitly in the current generator schema, so sessions are
excluded from identity scoring too.

RapidFuzz is optional. If unavailable, difflib.SequenceMatcher is used.
"""

from __future__ import annotations

import argparse
import csv
import itertools
import json
import re
from pathlib import Path
from difflib import SequenceMatcher
from typing import Any

IDENTITY_RECORD_TYPES = {"order", "enquiry", "gst", "udyam"}
SIGNAL_RECORD_TYPES = {"tender", "job_post", "session"}


def _normalise_name(value: str | None) -> str:
    """Basic name normalisation for the naive baseline only."""
    if not value:
        return ""
    value = value.lower().strip()
    value = re.sub(r"^m/s\s*", "", value)
    value = re.sub(r"[^a-z0-9\s]", " ", value)
    replacements = {
        "private limited": " ",
        "pvt ltd": " ",
        "p ltd": " ",
        "limited": " ",
        "llp": " ",
        "enterprises": " ",
        "enterprise": " ",
        "shree": "sri",
        "shri": "sri",
    }
    for old, new in replacements.items():
        value = value.replace(old, new)
    return " ".join(value.split())


def _name_similarity(a: str, b: str) -> float:
    """Return a similarity score in [0, 1]. RapidFuzz preferred when installed."""
    try:
        from rapidfuzz.fuzz import ratio
        return ratio(a, b) / 100.0
    except ImportError:
        return SequenceMatcher(None, a, b).ratio()


def _as_prediction_map(
    predictions: dict[str, str] | list[dict[str, Any]] | None,
    record_ids: set[str],
) -> dict[str, str]:
    if predictions is None:
        raise ValueError("predictions are required")
    if isinstance(predictions, dict):
        result = {str(k): str(v) for k, v in predictions.items()}
    else:
        result = {}
        for row in predictions:
            rid = row.get("record_id")
            cluster = row.get("predicted_account_id", row.get("account_id", row.get("company_id")))
            if rid is None or cluster is None:
                raise ValueError("Each prediction needs record_id and a cluster/account ID")
            result[str(rid)] = str(cluster)

    missing = record_ids - set(result)
    if missing:
        raise ValueError(f"Predictions missing {len(missing)} record IDs; example: {next(iter(missing))}")
    return result


def _truth_map(truth: list[dict[str, Any]]) -> dict[str, str]:
    result: dict[str, str] = {}
    for row in truth:
        rid = str(row["record_id"])
        cid = str(row["company_id"])
        if rid in result:
            raise ValueError(f"Duplicate record_id in truth: {rid}")
        if not cid:
            raise ValueError(f"Empty company_id in truth for {rid}")
        result[rid] = cid
    return result


def _identity_records(
    records: list[dict[str, Any]],
    truth_map: dict[str, str],
    include_types: set[str] | None = None,
) -> list[dict[str, Any]]:
    allowed = include_types or IDENTITY_RECORD_TYPES
    selected = []
    seen = set()
    for row in records:
        rid = str(row["record_id"])
        if rid in seen:
            raise ValueError(f"Duplicate record_id in records: {rid}")
        seen.add(rid)
        if rid not in truth_map:
            raise ValueError(f"Record {rid} has no truth mapping")
        if str(row.get("record_type", "")).lower() in allowed:
            selected.append(row)
    return selected


def _pair_counts(
    identity_records: list[dict[str, Any]],
    truth_map: dict[str, str],
    prediction_map: dict[str, str],
) -> tuple[int, int, int, int, list[dict[str, Any]]]:
    """Compute pairwise TP/FP/FN/TN and retain pair-level errors."""
    tp = fp = fn = tn = 0
    errors: list[dict[str, Any]] = []

    for a, b in itertools.combinations(identity_records, 2):
        aid, bid = str(a["record_id"]), str(b["record_id"])
        actual_same = truth_map[aid] == truth_map[bid]
        predicted_same = prediction_map[aid] == prediction_map[bid]

        if actual_same and predicted_same:
            tp += 1
        elif not actual_same and predicted_same:
            fp += 1
            errors.append({
                "kind": "wrong_merge",
                "a": aid,
                "b": bid,
                "evidence": _pair_evidence(a, b),
            })
        elif actual_same and not predicted_same:
            fn += 1
            errors.append({
                "kind": "missed",
                "a": aid,
                "b": bid,
                "evidence": _pair_evidence(a, b),
            })
        else:
            tn += 1

    return tp, fp, fn, tn, errors


def _pair_evidence(a: dict[str, Any], b: dict[str, Any]) -> list[str]:
    evidence = []
    for field, label in [
        ("gstin", "same GSTIN"),
        ("phone", "same phone"),
        ("email", "same email address"),
        ("ip_address", "shared IP"),
        ("pin", "same PIN"),
    ]:
        av, bv = (a.get(field) or "").strip().lower(), (b.get(field) or "").strip().lower()
        if av and av == bv:
            evidence.append(label)
    pan_a = (a.get("pan") or "").strip().upper()
    pan_b = (b.get("pan") or "").strip().upper()
    if not pan_a and len((a.get("gstin") or "")) == 15:
        pan_a = a["gstin"][2:12].upper()
    if not pan_b and len((b.get("gstin") or "")) == 15:
        pan_b = b["gstin"][2:12].upper()
    if pan_a and pan_b:
        evidence.append("same PAN" if pan_a == pan_b else "different PAN")

    na, nb = _normalise_name(a.get("company_name")), _normalise_name(b.get("company_name"))
    if na and nb:
        similarity = _name_similarity(na, nb)
        if similarity >= 0.90:
            evidence.append(f"name similarity {similarity:.2f}")
    return evidence


def _metric_result(
    identity_records: list[dict[str, Any]],
    truth_map: dict[str, str],
    prediction_map: dict[str, str],
) -> dict[str, Any]:
    tp, fp, fn, tn, errors = _pair_counts(identity_records, truth_map, prediction_map)
    true_pairs = tp + fn
    merged_pairs = tp + fp
    total_pairs = tp + fp + fn + tn
    match_rate = tp / true_pairs if true_pairs else 1.0
    false_merge_rate = fp / merged_pairs if merged_pairs else 0.0
    precision = tp / merged_pairs if merged_pairs else 1.0
    recall = match_rate
    f1 = (2 * precision * recall / (precision + recall)) if precision + recall else 0.0

    return {
        "identity_records": len(identity_records),
        "true_pairs": true_pairs,
        "predicted_pairs": merged_pairs,
        "total_pairs": total_pairs,
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "match_rate": round(match_rate, 6),
        "false_merge_rate": round(false_merge_rate, 6),
        "precision": round(precision, 6),
        "recall": round(recall, 6),
        "f1": round(f1, 6),
        "errors": errors,
    }


def match_rate(
    records: list[dict[str, Any]],
    truth: list[dict[str, Any]],
    predictions: dict[str, str] | list[dict[str, Any]],
    include_types: set[str] | None = None,
) -> float:
    """Return pairwise recall: correctly merged true pairs / all true pairs."""
    truth_map = _truth_map(truth)
    identity = _identity_records(records, truth_map, include_types)
    pred_map = _as_prediction_map(predictions, {str(r["record_id"]) for r in identity})
    result = _metric_result(identity, truth_map, pred_map)
    return result["match_rate"]


def false_merge_rate(
    records: list[dict[str, Any]],
    truth: list[dict[str, Any]],
    predictions: dict[str, str] | list[dict[str, Any]],
    include_types: set[str] | None = None,
) -> float:
    """Return wrong predicted pairs / all predicted merged pairs."""
    truth_map = _truth_map(truth)
    identity = _identity_records(records, truth_map, include_types)
    pred_map = _as_prediction_map(predictions, {str(r["record_id"]) for r in identity})
    result = _metric_result(identity, truth_map, pred_map)
    return result["false_merge_rate"]


def evaluate(
    records: list[dict[str, Any]],
    truth: list[dict[str, Any]],
    predictions: dict[str, str] | list[dict[str, Any]],
    include_types: set[str] | None = None,
) -> dict[str, Any]:
    """Return all pairwise metrics and the pair-level error list."""
    truth_map = _truth_map(truth)
    identity = _identity_records(records, truth_map, include_types)
    pred_map = _as_prediction_map(predictions, {str(r["record_id"]) for r in identity})
    return _metric_result(identity, truth_map, pred_map)


def error_list(
    records: list[dict[str, Any]],
    truth: list[dict[str, Any]],
    predictions: dict[str, str] | list[dict[str, Any]],
    include_types: set[str] | None = None,
) -> list[dict[str, Any]]:
    """Return wrong_merge and missed record pairs with their shared evidence."""
    return evaluate(records, truth, predictions, include_types)["errors"]


def naive_resolve(
    records: list[dict[str, Any]],
    name_threshold: float = 0.90,
    include_types: set[str] | None = None,
) -> dict[str, str]:
    """
    Produce the specified naive baseline by merging records sharing GSTIN,
    phone, exact email address, IP, or sufficiently similar normalised names.

    Returns {record_id: naive_cluster_id}. Uses union-find so transitive
    connections form one cluster.
    """
    allowed = include_types or IDENTITY_RECORD_TYPES
    selected = [
        r for r in records
        if str(r.get("record_type", "")).lower() in allowed
    ]
    parent = {str(r["record_id"]): str(r["record_id"]) for r in selected}

    def find(x: str) -> str:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: str, b: str) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    def nonempty(row: dict[str, Any], field: str) -> str:
        return str(row.get(field) or "").strip().lower()

    # Exact-key evidence. IP is intentionally included because this is the
    # deliberately simple baseline specified in the project plan.
    key_fields = ["gstin", "phone", "email", "ip_address"]
    key_owner: dict[tuple[str, str], str] = {}
    for row in selected:
        rid = str(row["record_id"])
        for field in key_fields:
            value = nonempty(row, field)
            if value:
                key = (field, value)
                if key in key_owner:
                    union(rid, key_owner[key])
                else:
                    key_owner[key] = rid

    # Pairwise fuzzy-name baseline.
    for a, b in itertools.combinations(selected, 2):
        an = _normalise_name(a.get("company_name"))
        bn = _normalise_name(b.get("company_name"))
        if an and bn and _name_similarity(an, bn) >= name_threshold:
            union(str(a["record_id"]), str(b["record_id"]))

    # Stable, deterministic cluster labels.
    roots = {}
    result = {}
    for rid in sorted(parent):
        root = find(rid)
        if root not in roots:
            roots[root] = f"N{len(roots) + 1:04d}"
        result[rid] = roots[root]
    return result


def compare_with_naive(
    records: list[dict[str, Any]],
    truth: list[dict[str, Any]],
    predictions: dict[str, str] | list[dict[str, Any]],
) -> dict[str, Any]:
    """Evaluate ProofGraph predictions and the naive baseline side by side."""
    proofgraph = evaluate(records, truth, predictions)
    naive_predictions = naive_resolve(records)
    naive = evaluate(records, truth, naive_predictions)
    return {"proofgraph": proofgraph, "naive": naive}



def main() -> None:
    """Generate a reproducible naive-baseline report from the M1 CSV files."""
    parser = argparse.ArgumentParser(description="Evaluate ProofGraph naive baseline")
    parser.add_argument("--data-dir", default="data", help="Folder containing records.csv and truth.csv")
    parser.add_argument("--output", default="reports/naive_baseline.json", help="JSON report path")
    args = parser.parse_args()

    data_dir = Path(args.data_dir)
    with (data_dir / "records.csv").open(newline="", encoding="utf-8") as f:
        records = list(csv.DictReader(f))
    with (data_dir / "truth.csv").open(newline="", encoding="utf-8") as f:
        truth = list(csv.DictReader(f))

    baseline_predictions = naive_resolve(records)
    baseline_result = evaluate(records, truth, baseline_predictions)
    report = {
        "dataset": {
            "records_file": str(data_dir / "records.csv"),
            "truth_file": str(data_dir / "truth.csv"),
            "total_records": len(records),
            "identity_records_scored": baseline_result["identity_records"],
        },
        "naive_baseline": {
            key: value for key, value in baseline_result.items() if key != "errors"
        },
        "errors": baseline_result["errors"],
        "proofgraph_result": None,
        "note": "ProofGraph metrics will be populated when M2 supplies predicted account clusters.",
    }
    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({
        "identity_records": report["dataset"]["identity_records_scored"],
        "naive_match_rate": report["naive_baseline"]["match_rate"],
        "naive_false_merge_rate": report["naive_baseline"]["false_merge_rate"],
        "tp": report["naive_baseline"]["tp"],
        "fp": report["naive_baseline"]["fp"],
        "fn": report["naive_baseline"]["fn"],
        "error_pairs": len(report["errors"]),
        "report": str(output_path),
    }, indent=2))


if __name__ == "__main__":
    main()
