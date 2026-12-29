import json
import sys
from pathlib import Path

import pytest
from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ai import benchmark
from api import routes_ask
from eval.make_questions import QUESTIONS_PATH


class NoGpuSampler:
    def __init__(self):
        self.available = False

    def start(self):
        return None

    def reset_peak(self):
        return None

    def snapshot(self):
        return {"available": False, "total_memory_mib": None, "peak_used_mib": None}

    def stop(self):
        return None


class LowGpuSampler(NoGpuSampler):
    def snapshot(self):
        return {"available": True, "total_memory_mib": 5120, "peak_used_mib": 900}


def test_run_benchmark_saves_nine_pair_schema_and_reuses_vector_hit_rate(tmp_path, monkeypatch):
    monkeypatch.setenv("MACHINE_NAME", "demo-laptop")
    monkeypatch.setenv("DEMO_MACHINE", "demo-laptop")
    monkeypatch.setattr(benchmark, "GpuSampler", NoGpuSampler)
    monkeypatch.setattr(
        benchmark,
        "installed_models",
        lambda url: set(benchmark.VECTOR_MODELS + benchmark.LLM_MODELS),
    )
    questions = json.loads(QUESTIONS_PATH.read_text(encoding="utf-8"))
    hybrid_calls = []

    def fake_hybrid(question, model, facts):
        hybrid_calls.append((question, model))
        item = next(candidate for candidate in questions if candidate["question"] == question)
        return {"fused_top8": [{"fact_id": item["gold_fact_ids"][0]}]}

    evaluation_calls = []

    def fake_evaluate(vector_model, llm, *, retrieval_results, hit_at_8):
        evaluation_calls.append((vector_model, llm, retrieval_results, hit_at_8))
        score = {"llama3.2:3b": (0.8, 1.0), "qwen2.5:3b": (0.95, 4.9), "qwen2.5:7b": (0.99, 5.0)}[llm]
        return {
            "hit@8": hit_at_8,
            "groundedness": score[0] + (0.01 if vector_model == "nomic-embed-text" else 0),
            "faithfulness": 0.9,
            "answer_accuracy": "25 of 30",
            "answer_accuracy_count": 25,
            "median_seconds": score[1],
            "completed": 30,
            "ollama_offline": False,
        }

    monkeypatch.setattr(benchmark, "hybrid", fake_hybrid)
    monkeypatch.setattr(benchmark, "get_facts", lambda: [])
    monkeypatch.setattr(benchmark, "evaluate", fake_evaluate)
    output = tmp_path / "demo-laptop.json"

    report = benchmark.run_benchmark(output_path=output)
    saved = json.loads(output.read_text(encoding="utf-8"))

    assert len(report["results"]) == 9
    assert len(hybrid_calls) == len(benchmark.VECTOR_MODELS) * len(questions)
    assert len(evaluation_calls) == 9
    assert saved["schema_version"] == 1
    assert saved["machine_name"] == "demo-laptop"
    assert set(saved) >= {"generated_at", "demo_machine", "chosen_for_demo", "gpu", "models", "results"}
    assert len(saved["results"]) == 9
    assert all(row["status"] == "complete" for row in saved["results"])
    assert all(
        set(row) >= {
            "vector_model", "llm", "status", "hit@8", "groundedness", "faithfulness",
            "answer_accuracy", "median_seconds", "peak_gpu_memory_mib", "chosen_for_demo",
        }
        for row in saved["results"]
    )
    assert saved["results"][0]["answer_accuracy"] == "25/30"
    assert saved["chosen_for_demo"] == {"vector_model": "nomic-embed-text", "llm": "qwen2.5:3b"}
    assert sum(row["chosen_for_demo"] for row in saved["results"]) == 1
    assert all(row["peak_gpu_memory_mib"] is None for row in saved["results"])


def test_demo_pair_requires_demo_machine_and_under_five_seconds():
    rows = [
        {"vector_model": "v1", "llm": "fast", "status": "complete", "groundedness": 0.9, "median_seconds": 4.99},
        {"vector_model": "v2", "llm": "slow", "status": "complete", "groundedness": 1.0, "median_seconds": 5.0},
        {"vector_model": "v3", "llm": "offline", "status": "not installed", "groundedness": 1.0, "median_seconds": 1.0},
    ]
    assert benchmark.choose_demo_pair(rows) == {"vector_model": "v1", "llm": "fast"}
    assert benchmark.choose_demo_pair(rows, demo_machine=False) is None


def test_gpu_sampler_handles_missing_nvidia_smi(monkeypatch):
    monkeypatch.setattr(benchmark.shutil, "which", lambda command: None)
    sampler = benchmark.GpuSampler()
    sampler.start()
    sampler.reset_peak()
    assert sampler.snapshot() == {"available": False, "total_memory_mib": None, "peak_used_mib": None}
    sampler.stop()


def test_benchmark_marks_models_not_installed_without_running_evaluation(tmp_path, monkeypatch):
    monkeypatch.setattr(benchmark, "GpuSampler", NoGpuSampler)
    monkeypatch.setattr(benchmark, "installed_models", lambda url: set())
    monkeypatch.setattr(benchmark, "evaluate", lambda *args, **kwargs: pytest.fail("unavailable models must not run"))

    report = benchmark.run_benchmark(output_path=tmp_path / "unavailable.json")

    assert len(report["results"]) == 9
    assert all(row["status"] == "not installed" for row in report["results"])


def test_benchmark_skips_seven_b_model_below_configured_gpu_memory(tmp_path, monkeypatch):
    monkeypatch.setattr(benchmark, "GpuSampler", LowGpuSampler)
    monkeypatch.setattr(benchmark, "MIN_GPU_MEMORY_MIB", 6144)
    monkeypatch.setattr(
        benchmark,
        "installed_models",
        lambda url: set(benchmark.VECTOR_MODELS + benchmark.LLM_MODELS),
    )
    monkeypatch.setattr(benchmark, "get_facts", lambda: [])
    monkeypatch.setattr(benchmark, "hybrid", lambda *args, **kwargs: {"fused_top8": []})
    evaluated = []

    def fake_evaluate(vector_model, llm, **kwargs):
        evaluated.append(llm)
        return {
            "hit@8": 0.0,
            "groundedness": 0.0,
            "faithfulness": 0.0,
            "answer_accuracy_count": 0,
            "answer_accuracy": "0 of 30",
            "median_seconds": 1.0,
            "completed": 30,
            "ollama_offline": False,
        }

    monkeypatch.setattr(benchmark, "evaluate", fake_evaluate)
    report = benchmark.run_benchmark(output_path=tmp_path / "small-gpu.json")

    skipped = [row for row in report["results"] if row["llm"] == "qwen2.5:7b"]
    assert len(skipped) == 3
    assert all(row["status"] == "skipped_gpu_memory" for row in skipped)
    assert all(llm != "qwen2.5:7b" for llm in evaluated)


def test_benchmark_routes_return_saved_files_status_and_conflict(tmp_path, monkeypatch):
    result = {"machine_name": "p15", "results": []}
    (tmp_path / "p15.json").write_text(json.dumps(result), encoding="utf-8")
    monkeypatch.setattr(routes_ask, "RESULTS_DIR", tmp_path)
    monkeypatch.setattr(routes_ask, "get_run_status", lambda: {"running": True, "progress": 25})
    response = routes_ask.read_model_benchmarks()
    assert response == {"machines": {"p15": result}, "current_run": {"running": True, "progress": 25}}

    monkeypatch.setattr(routes_ask, "start_background_run", lambda: False)
    with pytest.raises(HTTPException) as error:
        routes_ask.start_model_benchmark()
    assert getattr(error.value, "status_code", None) == 409
