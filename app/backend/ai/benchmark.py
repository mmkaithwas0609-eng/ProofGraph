"""Local model-pair benchmarks and background-run state."""
from __future__ import annotations

import json
import logging
import os
import platform
import re
import shutil
import subprocess
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

from ai.facts import get_facts
from ai.llm import installed_models
from ai.retrieve import hybrid
from ai.vectors import OllamaUnavailable, _ollama_url
from eval.make_questions import QUESTIONS_PATH
from eval.run_eval import evaluate


LOGGER = logging.getLogger(__name__)
VECTOR_MODELS = ("nomic-embed-text", "mxbai-embed-large", "bge-m3")
LLM_MODELS = ("llama3.2:3b", "qwen2.5:3b", "qwen2.5:7b")
RESULTS_DIR = Path(__file__).resolve().parents[1] / "eval" / "benchmark_results"
MIN_GPU_MEMORY_MIB = int(os.environ.get("BENCHMARK_MIN_GPU_MEMORY_MIB", "6144"))
_RUN_LOCK = threading.Lock()
_RUN_THREAD: threading.Thread | None = None
_RUN_STATUS: dict = {
    "running": False,
    "progress": 0,
    "completed_pairs": 0,
    "total_pairs": 9,
    "current_pair": None,
    "error": None,
    "result_file": None,
}


def _machine_name() -> str:
    value = os.environ.get("MACHINE_NAME") or platform.node() or "unknown"
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", value).strip("._-")
    return cleaned or "unknown"


def _normalized_machine_name(value: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", value).strip("._-").casefold()


def _model_installed(requested: str, installed: set[str]) -> bool:
    if requested in installed:
        return True
    requested_base, separator, requested_tag = requested.partition(":")
    if not separator:
        return any(name == requested_base or name == f"{requested_base}:latest" for name in installed)
    return any(name == requested or name == f"{requested_base}:{requested_tag}" for name in installed)


class GpuSampler:
    def __init__(self, interval_seconds: float = 0.5):
        self.interval_seconds = interval_seconds
        self.executable = shutil.which("nvidia-smi")
        self.available = self.executable is not None
        self.total_memory_mib: int | None = None
        self.peak_used_mib: int | None = None
        self._stop = threading.Event()
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None

    def _sample(self) -> None:
        if not self.executable:
            return
        try:
            result = subprocess.run(
                [
                    self.executable,
                    "--query-gpu=memory.used,memory.total",
                    "--format=csv,noheader,nounits",
                ],
                capture_output=True,
                check=True,
                text=True,
                timeout=2,
            )
            samples = []
            for line in result.stdout.splitlines():
                used, total = (int(value.strip()) for value in line.split(",", maxsplit=1))
                samples.append((used, total))
            if not samples:
                return
        except (OSError, subprocess.SubprocessError, ValueError):
            self.available = False
            return
        used_mib = sum(used for used, _ in samples)
        total_mib = sum(total for _, total in samples)
        with self._lock:
            self.total_memory_mib = total_mib
            self.peak_used_mib = max(self.peak_used_mib or 0, used_mib)

    def _run(self) -> None:
        while not self._stop.is_set():
            self._sample()
            self._stop.wait(self.interval_seconds)

    def start(self) -> None:
        if not self.available:
            return
        self._sample()
        self._thread = threading.Thread(target=self._run, name="proofgraph-gpu-sampler", daemon=True)
        self._thread.start()

    def reset_peak(self) -> None:
        with self._lock:
            self.peak_used_mib = None
        self._sample()

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=3)
        self._sample()

    def snapshot(self) -> dict:
        with self._lock:
            return {
                "available": self.available,
                "total_memory_mib": self.total_memory_mib,
                "peak_used_mib": self.peak_used_mib,
            }


def choose_demo_pair(results: list[dict], demo_machine: bool = True) -> dict | None:
    if not demo_machine:
        return None
    eligible = [
        row for row in results
        if row.get("status") == "complete"
        and isinstance(row.get("groundedness"), (float, int))
        and isinstance(row.get("median_seconds"), (float, int))
        and row["median_seconds"] < 5
    ]
    if not eligible:
        return None
    best = min(
        eligible,
        key=lambda row: (
            -float(row["groundedness"]),
            float(row["median_seconds"]),
            row["vector_model"],
            row["llm"],
        ),
    )
    return {"vector_model": best["vector_model"], "llm": best["llm"]}


def _pair_result(
    vector_model: str,
    llm: str,
    gpu: dict,
    status: str,
    detail: str | None = None,
    hit_at_8: float | None = None,
) -> dict:
    return {
        "vector_model": vector_model,
        "llm": llm,
        "status": status,
        "detail": detail,
        "hit@8": hit_at_8,
        "groundedness": None,
        "faithfulness": None,
        "answer_accuracy": None,
        "answer_accuracy_count": None,
        "median_seconds": None,
        "peak_gpu_memory_mib": gpu.get("peak_used_mib"),
        "completed_questions": 0,
        "chosen_for_demo": False,
    }


def _save_report(report: dict, output_path: Path) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = output_path.with_suffix(output_path.suffix + ".tmp")
    temporary_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    temporary_path.replace(output_path)


def _run_benchmark(
    sampler: GpuSampler,
    output_path: str | Path | None = None,
    progress: Callable[[int, str], None] | None = None,
) -> dict:
    machine_name = _machine_name()
    demo_machine = os.environ.get("DEMO_MACHINE", "")
    is_demo_machine = bool(demo_machine) and _normalized_machine_name(machine_name) == _normalized_machine_name(demo_machine)
    file_path = Path(output_path) if output_path is not None else RESULTS_DIR / f"{machine_name}.json"
    questions = json.loads(QUESTIONS_PATH.read_text(encoding="utf-8"))
    facts = get_facts()
    all_results = []
    try:
        ollama_url = _ollama_url()
        installed = installed_models(ollama_url)
    except OllamaUnavailable as error:
        installed = None
        ollama_error = str(error)
    else:
        ollama_error = None

    retrieval_by_vector: dict[str, list[dict]] = {}
    hit_at_8_by_vector: dict[str, float] = {}
    retrieval_gpu_peak_by_vector: dict[str, int | None] = {}
    if installed is not None:
        for vector_model in VECTOR_MODELS:
            if not _model_installed(vector_model, installed):
                continue
            if progress:
                progress(0, f"Preparing retrieval for {vector_model}")
            sampler.reset_peak()
            prepared = [hybrid(item["question"], vector_model, facts=facts) for item in questions]
            retrieval_by_vector[vector_model] = prepared
            retrieval_gpu_peak_by_vector[vector_model] = sampler.snapshot()["peak_used_mib"]
            hit_at_8_by_vector[vector_model] = sum(
                any(hit["fact_id"] in item["gold_fact_ids"] for hit in result["fused_top8"][:8])
                for item, result in zip(questions, prepared)
            ) / len(questions)

    total = len(VECTOR_MODELS) * len(LLM_MODELS)
    index = 0
    for vector_model in VECTOR_MODELS:
        for llm in LLM_MODELS:
            index += 1
            pair = f"{vector_model} / {llm}"
            if progress:
                progress(round((index - 1) * 100 / total), pair)
            sampler.reset_peak()
            gpu = sampler.snapshot()
            pair_hit_at_8 = hit_at_8_by_vector.get(vector_model)
            retrieval_peak = retrieval_gpu_peak_by_vector.get(vector_model)
            if retrieval_peak is not None:
                gpu["peak_used_mib"] = max(gpu.get("peak_used_mib") or 0, retrieval_peak)
            if installed is None:
                result = _pair_result(vector_model, llm, gpu, "ollama_offline", ollama_error)
            elif not _model_installed(vector_model, installed):
                result = _pair_result(vector_model, llm, gpu, "not installed", vector_model)
            elif not _model_installed(llm, installed):
                result = _pair_result(vector_model, llm, gpu, "not installed", llm, pair_hit_at_8)
            elif (
                llm == "qwen2.5:7b"
                and gpu["total_memory_mib"] is not None
                and gpu["total_memory_mib"] < MIN_GPU_MEMORY_MIB
            ):
                result = _pair_result(
                    vector_model,
                    llm,
                    gpu,
                    "skipped_gpu_memory",
                    f"GPU total {gpu['total_memory_mib']} MiB is below {MIN_GPU_MEMORY_MIB} MiB.",
                    pair_hit_at_8,
                )
            else:
                evaluation = evaluate(
                    vector_model,
                    llm,
                    retrieval_results=retrieval_by_vector[vector_model],
                    hit_at_8=hit_at_8_by_vector[vector_model],
                )
                gpu = sampler.snapshot()
                if retrieval_peak is not None:
                    gpu["peak_used_mib"] = max(gpu.get("peak_used_mib") or 0, retrieval_peak)
                status = "ollama_offline" if evaluation["ollama_offline"] else "complete"
                result = {
                    "vector_model": vector_model,
                    "llm": llm,
                    "status": status,
                    "detail": None if status == "complete" else "Ollama became unavailable during evaluation.",
                    "hit@8": evaluation["hit@8"],
                    "groundedness": evaluation["groundedness"],
                    "faithfulness": evaluation["faithfulness"],
                    "answer_accuracy": f"{evaluation['answer_accuracy_count']}/30",
                    "answer_accuracy_count": evaluation["answer_accuracy_count"],
                    "median_seconds": evaluation["median_seconds"],
                    "peak_gpu_memory_mib": gpu.get("peak_used_mib"),
                    "completed_questions": evaluation["completed"],
                    "chosen_for_demo": False,
                }
            all_results.append(result)
            if progress:
                progress(round(index * 100 / total), pair)

    sampler.stop()
    gpu = sampler.snapshot()
    chosen = choose_demo_pair(all_results, is_demo_machine)
    if chosen:
        for item in all_results:
            item["chosen_for_demo"] = (
                item["vector_model"] == chosen["vector_model"] and item["llm"] == chosen["llm"]
            )
    report = {
        "schema_version": 1,
        "machine_name": machine_name,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "demo_machine": demo_machine or None,
        "chosen_for_demo": chosen,
        "gpu": gpu,
        "models": {"vector": list(VECTOR_MODELS), "llm": list(LLM_MODELS)},
        "results": all_results,
    }
    _save_report(report, file_path)
    report["result_file"] = str(file_path)
    return report


def run_benchmark(
    output_path: str | Path | None = None,
    progress: Callable[[int, str], None] | None = None,
) -> dict:
    sampler = GpuSampler()
    try:
        sampler.start()
        return _run_benchmark(sampler, output_path, progress)
    finally:
        sampler.stop()


def get_run_status() -> dict:
    with _RUN_LOCK:
        return dict(_RUN_STATUS)


def _set_run_status(**values) -> None:
    with _RUN_LOCK:
        _RUN_STATUS.update(values)


def _run_in_background() -> None:
    try:
        report = run_benchmark(
            progress=lambda percent, pair: _set_run_status(
                progress=percent,
                current_pair=pair,
                completed_pairs=(percent * 9 + 99) // 100,
            )
        )
    except Exception as error:
        LOGGER.exception("Local model benchmark failed.")
        _set_run_status(running=False, error=str(error), current_pair=None)
        return
    _set_run_status(
        running=False,
        progress=100,
        completed_pairs=9,
        current_pair=None,
        error=None,
        result_file=report["result_file"],
    )


def start_background_run() -> bool:
    global _RUN_THREAD
    with _RUN_LOCK:
        if _RUN_STATUS["running"]:
            return False
        _RUN_STATUS.update(
            running=True,
            progress=0,
            completed_pairs=0,
            total_pairs=9,
            current_pair=None,
            error=None,
            result_file=None,
        )
        _RUN_THREAD = threading.Thread(
            target=_run_in_background,
            name="proofgraph-model-benchmark",
            daemon=True,
        )
        _RUN_THREAD.start()
        return True
