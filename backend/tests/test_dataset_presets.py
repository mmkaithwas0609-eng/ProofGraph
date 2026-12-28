import pytest

import generator


def test_dataset_presets(monkeypatch):
    monkeypatch.delenv("DATASET", raising=False)
    assert generator.dataset_config()["records"] == 3000
    monkeypatch.setenv("DATASET", "demo")
    cfg = generator.dataset_config()
    records, _ = generator.make_dataset(cfg["seed"], noise=cfg["noise"], records_wanted=cfg["records"])
    assert len(records) == 300
    with pytest.raises(ValueError):
        generator.dataset_config("huge")
