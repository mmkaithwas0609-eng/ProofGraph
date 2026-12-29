"""M4 (C1) - the data folder is read at call time, and DATASET=demo picks the demo files."""
from pathlib import Path

import db


def test_data_dir_follows_env_at_call_time(monkeypatch, tmp_path):
    monkeypatch.setenv("PROOFGRAPH_DATA", str(tmp_path))
    assert db.data_dir() == tmp_path
    monkeypatch.delenv("PROOFGRAPH_DATA")
    assert db.data_dir() == Path(db.BASE) / "data"


def test_demo_dataset_used_when_present(monkeypatch, tmp_path):
    monkeypatch.setenv("PROOFGRAPH_DATA", str(tmp_path))
    for name in ("records.csv", "truth.csv", "records_demo.csv", "truth_demo.csv"):
        (tmp_path / name).write_text("x\n", encoding="utf-8")
    monkeypatch.setenv("DATASET", "demo")
    assert db.dataset_files() == (tmp_path / "records_demo.csv", tmp_path / "truth_demo.csv")
    monkeypatch.setenv("DATASET", "full")
    assert db.dataset_files() == (tmp_path / "records.csv", tmp_path / "truth.csv")


def test_demo_falls_back_to_full_when_missing(monkeypatch, tmp_path):
    monkeypatch.setenv("PROOFGRAPH_DATA", str(tmp_path))
    monkeypatch.setenv("DATASET", "demo")
    assert db.dataset_files() == (tmp_path / "records.csv", tmp_path / "truth.csv")
