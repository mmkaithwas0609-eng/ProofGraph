"""Save the accuracy numbers and learned weights measured on demo600 (synthetic, with an answer key).

Real companies have no answer key, so the real-data view quotes these and says where they come from.
Run from backend/ after changing the matcher:  python -m eval.save_benchmark
"""
from __future__ import annotations

import json
import os
import shutil
import tempfile
from pathlib import Path

import db
from ai import learned


def measure() -> dict:
    """Measured on a throwaway copy, so labels saved in a local database cannot change the result."""
    old = {k: os.environ.pop(k, None) for k in ("PROOFGRAPH_DATA", "DATABASE_URL")}
    try:
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            for name in ("records_demo600.csv", "truth_demo600.csv"):
                shutil.copy(db.STATIC / name, folder)
            os.environ["PROOFGRAPH_DATA"] = folder
            store = db.Store("demo600")
            result = {"dataset": "demo600", "metrics": {k: v for k, v in store.metrics.items() if k != "errors"},
                      "learned": learned.model(store)}
            store.con.close()
            return result
    finally:
        os.environ.pop("PROOFGRAPH_DATA", None)
        os.environ.update({k: v for k, v in old.items() if v is not None})


if __name__ == "__main__":
    path = Path(db.STATIC) / "benchmark_demo600.json"
    path.write_text(json.dumps(measure(), indent=1), encoding="utf-8")
    print(f"Saved {path}")
