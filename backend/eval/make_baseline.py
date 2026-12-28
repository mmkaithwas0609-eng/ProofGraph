"""Rebuild eval/baseline.json from the shipped dataset, through the same pipeline the app uses.

    cd backend
    python eval/make_baseline.py

Why through the app: resolver.resolve() expects records adapted by db.adapt()
(name, ip, type, days_ago...). Feeding it raw CSV rows drops evidence and
under-reports the match rate (91% instead of the app's 99.7%).
"""
from __future__ import annotations

import datetime as dt
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))


def _side(counts: dict, identity_records: int) -> dict:
    tp, fp, fn = counts["tp"], counts["fp"], counts["fn"]
    total = identity_records * (identity_records - 1) // 2
    predicted = tp + fp
    precision = tp / predicted if predicted else 1.0
    recall = tp / (tp + fn) if tp + fn else 1.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return {"identity_records": identity_records, "true_pairs": tp + fn, "predicted_pairs": predicted,
            "total_pairs": total, "tp": tp, "fp": fp, "fn": fn, "tn": total - tp - fp - fn,
            "match_rate": round(recall, 6), "false_merge_rate": round(fp / predicted, 6) if predicted else 0.0,
            "precision": round(precision, 6), "recall": round(recall, 6), "f1": round(f1, 6)}


def main() -> None:
    tmp = Path(tempfile.mkdtemp())
    for name in ("records.csv", "truth.csv", "product_aliases.json", "prices.json", "pin_district.json"):
        shutil.copy(BACKEND / "data" / name, tmp / name)
    os.environ["PROOFGRAPH_DATA"] = str(tmp)
    os.environ["DATASET"] = "full"
    os.environ["MATCHER"] = "rules"
    import db
    store = db.Store()
    m = store.metrics
    out = {
        "baseline_version": "c01-rule-based-v1",
        "created_at": dt.date.today().isoformat(),
        "dataset": {"records_file": "backend/data/records.csv", "truth_file": "backend/data/truth.csv",
                    "total_records": len(store.rows), "identity_records_scored": m["identity_records"],
                    "account_count": len(store.accounts)},
        "method": "Rule-based resolver run by db.Store (records adapted by db.adapt, no review labels); "
                  "scored with db.fast_evaluate, which gives the same numbers as metrics.evaluate.",
        "proofgraph": _side(m["proofgraph"], m["identity_records"]),
        "naive": _side(m["naive"], m["identity_records"]),
        "notes": [
            "This is the pre-ML baseline for comparison; do not overwrite it during model training.",
            "Use company-level train/test splits for subsequent learned-model evaluation.",
            "Preserve PAN cannot-link and minimum evidence safeguards in the learned resolver.",
        ],
    }
    store.con.close()
    shutil.rmtree(tmp, ignore_errors=True)
    path = BACKEND / "eval" / "baseline.json"
    path.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {path}: match {out['proofgraph']['match_rate']:.4f}, false merges {out['proofgraph']['false_merge_rate']:.4f}")


if __name__ == "__main__":
    main()
