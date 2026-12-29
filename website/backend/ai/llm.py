"""Local Ollama chat completion for evidence-bounded answers."""
from __future__ import annotations

import os
import re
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
    "Return one JSON object with a sentences array containing 1 to 3 short sentences. "
    "Every item must have only text and fact_ids. Put the IDs in fact_ids, not in text, "
    "and use only IDs from the provided facts. Use the facts' wording; do not paraphrase "
    "a claim in a way that changes its source, value, confidence, or state. Never add "
    "numbers, GSTINs, PINs, product names, or company names absent from the cited facts. "
    "If no provided fact answers the question, return one item with text "
    "'Not found in the provided records.' and an empty fact_ids array."
)
_FACT_ID = re.compile(r"\[(F-[0-9a-f]{8})\]", re.IGNORECASE)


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


def _response_schema(user: str) -> dict:
    facts_section = user.partition("\n\nFacts:\n")[2]
    allowed_ids = list(dict.fromkeys(_FACT_ID.findall(facts_section)))
    id_schema = {"type": "string"}
    if allowed_ids:
        id_schema["enum"] = allowed_ids
    return {
        "type": "object",
        "properties": {
            "sentences": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "text": {"type": "string", "maxLength": 280},
                        "fact_ids": {
                            "type": "array",
                            "items": id_schema,
                            "uniqueItems": True,
                            "maxItems": min(8, len(allowed_ids)),
                        },
                    },
                    "required": ["text", "fact_ids"],
                    "additionalProperties": False,
                },
                "minItems": 1,
                "maxItems": 3,
            }
        },
        "required": ["sentences"],
        "additionalProperties": False,
    }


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
        "format": _response_schema(user),
        "stream": False,
        "options": {"temperature": 0, "num_ctx": 4096, "num_predict": 256},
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
