"""C1 baseline artifact contract."""
import json
from pathlib import Path


def test_rule_based_accuracy_baseline_is_present_and_valid():
    path = Path(__file__).resolve().parents[1] / "eval" / "baseline.json"
    baseline = json.loads(path.read_text(encoding="utf-8"))
    assert baseline["baseline_version"] == "c01-rule-based-v1"
    assert baseline["dataset"]["total_records"] == 3000
    assert baseline["proofgraph"]["false_merge_rate"] == 0.0
    assert baseline["proofgraph"]["match_rate"] > 0.0
