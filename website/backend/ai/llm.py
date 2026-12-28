"""Local Ollama chat completion for evidence-bounded answers."""
from __future__ import annotations

import os
import threading
import time
from dataclasses import dataclass

import httpx

from .vectors import OllamaUnavailable, _ollama_url


DEFAULT_LLM = os.environ.get("DEFAULT_LLM", "qwen2.5:3b")
LOCAL_OLLAMA_URL = "http://localhost:11434"
LOCAL_FALLBACK_LLM = "llama3.2:3b"
HEALTH_TIMEOUT_SECONDS = 2.0
CHAT_TIMEOUT_SECONDS = 180.0
CIRCUIT_BREAKER_SECONDS = 30.0
_CIRCUIT_LOCK = threading.Lock()
_CIRCUIT_UNTIL: dict[str, float] = {}
SYSTEM_PROMPT = (
    "Answer in 2 to 5 short sentences using only the facts provided. End every sentence "
    "with the fact ID or IDs it relies on in square brackets. Never add numbers, GSTINs, "
    "PINs, product names, or company names that are not in the provided facts. Do not "
    "change a fact's confidence or state. If the facts do not answer the question, reply "
    "exactly: Not enough evidence in the records."
)


@dataclass(frozen=True)
class ChatOutcome:
    text: str | None
    model: str | None
    fallback_used: str
    error: str | None = None


def _client_factory(timeout: httpx.Timeout) -> httpx.Client:
    return httpx.Client(timeout=timeout)


def build_user_prompt(question: str, top_facts: list[dict], facts_by_id: dict[str, dict]) -> str:
    lines = [f"[{hit['fact_id']}] {facts_by_id[hit['fact_id']]['text']}" for hit in top_facts[:8]]
    return f"Question: {question}\n\nFacts:\n" + "\n".join(lines)


def _chat_at_url(model: str, system: str, user: str, url: str) -> str:
    timeout = httpx.Timeout(
        CHAT_TIMEOUT_SECONDS,
        connect=2.0,
        read=CHAT_TIMEOUT_SECONDS,
        write=CHAT_TIMEOUT_SECONDS,
        pool=2.0,
    )
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "stream": False,
        "options": {"temperature": 0, "num_ctx": 4096, "num_predict": 192},
    }
    try:
        with _client_factory(timeout) as client:
            response = client.post(f"{url}/api/chat", json=payload)
            response.raise_for_status()
    except httpx.TimeoutException as error:
        raise OllamaUnavailable(f"Ollama chat timed out after {CHAT_TIMEOUT_SECONDS:g} seconds.") from error
    except httpx.HTTPStatusError as error:
        raise OllamaUnavailable(
            f"Ollama chat returned HTTP {error.response.status_code}: {error.response.text[:300]}"
        ) from error
    except httpx.HTTPError as error:
        raise OllamaUnavailable(f"Could not reach local Ollama at {url}: {error}") from error
    try:
        content = response.json()["message"]["content"]
    except (ValueError, KeyError, TypeError) as error:
        raise OllamaUnavailable("Ollama chat returned an invalid response shape.") from error
    if not isinstance(content, str):
        raise OllamaUnavailable("Ollama chat returned no answer text.")
    return content.strip()


def chat(model: str, system: str, user: str) -> str:
    """Request one non-streaming, deterministic answer from the configured local service."""
    return _chat_at_url(model, system, user, _ollama_url())


def installed_models(url: str | None = None) -> set[str]:
    """Return model names from this machine's local Ollama tags endpoint."""
    target = url or _ollama_url()
    timeout = httpx.Timeout(HEALTH_TIMEOUT_SECONDS, connect=HEALTH_TIMEOUT_SECONDS)
    try:
        with _client_factory(timeout) as client:
            response = client.get(f"{target}/api/tags")
            response.raise_for_status()
            body = response.json()
    except httpx.TimeoutException as error:
        raise OllamaUnavailable(f"Ollama health check timed out after {HEALTH_TIMEOUT_SECONDS:g} seconds.") from error
    except httpx.HTTPStatusError as error:
        raise OllamaUnavailable(
            f"Ollama tags returned HTTP {error.response.status_code}: {error.response.text[:300]}"
        ) from error
    except httpx.HTTPError as error:
        raise OllamaUnavailable(f"Could not reach local Ollama at {target}: {error}") from error
    except ValueError as error:
        raise OllamaUnavailable("Ollama tags returned invalid JSON.") from error
    models = body.get("models") if isinstance(body, dict) else None
    if not isinstance(models, list):
        raise OllamaUnavailable("Ollama tags returned an invalid model list.")
    names = {
        item.get("name") or item.get("model")
        for item in models
        if isinstance(item, dict) and isinstance(item.get("name") or item.get("model"), str)
    }
    return names


def _circuit_open(url: str) -> bool:
    now = time.monotonic()
    with _CIRCUIT_LOCK:
        until = _CIRCUIT_UNTIL.get(url, 0.0)
        if until > now:
            return True
        _CIRCUIT_UNTIL.pop(url, None)
        return False


def _record_unhealthy(url: str) -> None:
    with _CIRCUIT_LOCK:
        _CIRCUIT_UNTIL[url] = time.monotonic() + CIRCUIT_BREAKER_SECONDS


def _healthy(url: str) -> bool:
    if _circuit_open(url):
        return False
    try:
        installed_models(url)
    except OllamaUnavailable:
        _record_unhealthy(url)
        return False
    with _CIRCUIT_LOCK:
        _CIRCUIT_UNTIL.pop(url, None)
    return True


def chat_with_fallback(model: str, system: str, user: str) -> ChatOutcome:
    """Try configured local Ollama, then local llama3.2:3b, then evidence-only output."""
    primary_url = None
    primary_error = None
    try:
        primary_url = _ollama_url()
    except OllamaUnavailable as error:
        primary_error = str(error)

    primary_healthy = bool(primary_url and _healthy(primary_url))
    if primary_healthy:
        try:
            return ChatOutcome(
                text=_chat_at_url(model, system, user, primary_url),
                model=model,
                fallback_used="none",
            )
        except OllamaUnavailable as error:
            primary_error = str(error)

    local_healthy = primary_healthy if primary_url == LOCAL_OLLAMA_URL else _healthy(LOCAL_OLLAMA_URL)
    if local_healthy and not (primary_url == LOCAL_OLLAMA_URL and model == LOCAL_FALLBACK_LLM):
        try:
            return ChatOutcome(
                text=_chat_at_url(LOCAL_FALLBACK_LLM, system, user, LOCAL_OLLAMA_URL),
                model=LOCAL_FALLBACK_LLM,
                fallback_used="local_llama3.2:3b",
            )
        except OllamaUnavailable as error:
            primary_error = str(error)

    return ChatOutcome(
        text=None,
        model=None,
        fallback_used="keyword_only",
        error=primary_error or "Configured and local Ollama services are unavailable.",
    )
