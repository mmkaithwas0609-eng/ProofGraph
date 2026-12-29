"""Local Ollama embeddings with a persistent SQLite cache."""
from __future__ import annotations

import hashlib
import json
import logging
import os
import sqlite3
import tempfile
import threading
from pathlib import Path
from urllib.parse import urlsplit

import httpx
import numpy as np

from .facts import Fact, get_facts
from .keyword import expand_query


LOGGER = logging.getLogger(__name__)
BACKEND_DIR = Path(__file__).resolve().parents[1]
# Vercel only allows writing to the temp folder.
CACHE_PATH = (Path(tempfile.gettempdir()) if os.environ.get("VERCEL") == "1" else BACKEND_DIR / "data") / "vector_cache.db"


def _load_local_settings() -> None:
    path = BACKEND_DIR / ".env"
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except FileNotFoundError:
        return
    for raw_line in lines:
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()
        key, separator, value = line.partition("=")
        if not separator or key.strip() not in {
            "OLLAMA_URL", "DEFAULT_VECTOR_MODEL", "DEFAULT_LLM", "MACHINE_NAME", "DEMO_MACHINE",
            "GROUNDING_COSINE", "BENCHMARK_MIN_GPU_MEMORY_MIB",
        }:
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
            value = value[1:-1]
        os.environ.setdefault(key.strip(), value)


_load_local_settings()
DEFAULT_VECTOR_MODEL = os.environ.get("DEFAULT_VECTOR_MODEL", "nomic-embed-text")
_PRECOMPUTE_LOCK = threading.Lock()
_PRECOMPUTE_THREAD: threading.Thread | None = None


class OllamaUnavailable(RuntimeError):
    """Raised when local Ollama embeddings cannot be obtained."""


class _UnsupportedEndpoint(Exception):
    pass


def _ollama_url() -> str:
    url = os.environ.get("OLLAMA_URL", "http://localhost:11434").rstrip("/")
    host = urlsplit(url).hostname
    if host not in {"localhost", "127.0.0.1", "::1"}:
        raise OllamaUnavailable("OLLAMA_URL must point to a local Ollama service; remote inference is disabled.")
    return url


class VectorCache:
    def __init__(self, path: str | Path | None = None):
        self.path = Path(path) if path is not None else CACHE_PATH
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(self.path) as connection:
            connection.execute(
                "CREATE TABLE IF NOT EXISTS embeddings "
                "(model TEXT NOT NULL, text_hash TEXT NOT NULL, vector TEXT NOT NULL, "
                "PRIMARY KEY (model, text_hash))"
            )

    @staticmethod
    def _key(text: str) -> str:
        return hashlib.sha1(text.encode("utf-8")).hexdigest()

    def get_many(self, model: str, texts: list[str]) -> dict[str, np.ndarray]:
        keys = {self._key(text): text for text in texts}
        if not keys:
            return {}
        rows = []
        key_list = list(keys)
        with sqlite3.connect(self.path) as connection:
            for start in range(0, len(key_list), 500):
                batch = key_list[start:start + 500]
                placeholders = ",".join("?" for _ in batch)
                rows.extend(
                    connection.execute(
                        f"SELECT text_hash, vector FROM embeddings WHERE model = ? AND text_hash IN ({placeholders})",
                        [model, *batch],
                    ).fetchall()
                )
        return {keys[key]: np.asarray(json.loads(vector), dtype=np.float32) for key, vector in rows}

    def put_many(self, model: str, vectors: dict[str, np.ndarray]) -> None:
        rows = [
            (model, self._key(text), json.dumps(vector.tolist(), separators=(",", ":")))
            for text, vector in vectors.items()
        ]
        if rows:
            with sqlite3.connect(self.path) as connection:
                connection.executemany(
                    "INSERT OR REPLACE INTO embeddings (model, text_hash, vector) VALUES (?, ?, ?)",
                    rows,
                )


def _post_json(client: httpx.Client, url: str, path: str, body: dict) -> dict:
    try:
        response = client.post(f"{url}{path}", json=body)
    except httpx.TimeoutException as error:
        raise OllamaUnavailable(f"Ollama timed out calling {path}; connect timeout is 2s and read timeout is 30s.") from error
    except httpx.HTTPError as error:
        raise OllamaUnavailable(f"Could not reach local Ollama at {url}: {error}") from error
    if response.status_code == 404:
        detail = response.text[:300]
        if "model" in detail.lower() and "not found" in detail.lower():
            raise OllamaUnavailable(f"Ollama embedding model is unavailable: {detail}")
        raise _UnsupportedEndpoint
    if response.status_code == 405:
        raise _UnsupportedEndpoint
    try:
        response.raise_for_status()
    except httpx.HTTPStatusError as error:
        raise OllamaUnavailable(f"Ollama returned HTTP {response.status_code} from {path}: {response.text[:300]}") from error
    try:
        return response.json()
    except ValueError as error:
        raise OllamaUnavailable(f"Ollama returned invalid JSON from {path}.") from error


def _embed_batch(client: httpx.Client, model: str, texts: list[str]) -> list[list[float]]:
    url = _ollama_url()
    try:
        body = _post_json(client, url, "/api/embed", {"model": model, "input": texts})
        embeddings = body.get("embeddings")
        if not isinstance(embeddings, list) or len(embeddings) != len(texts):
            raise OllamaUnavailable("Ollama /api/embed returned an unexpected embedding count.")
        return embeddings
    except _UnsupportedEndpoint:
        vectors = []
        try:
            for text in texts:
                body = _post_json(client, url, "/api/embeddings", {"model": model, "prompt": text})
                vector = body.get("embedding")
                if not isinstance(vector, list):
                    raise OllamaUnavailable("Ollama /api/embeddings returned no embedding.")
                vectors.append(vector)
        except _UnsupportedEndpoint as error:
            raise OllamaUnavailable("Local Ollama supports neither /api/embed nor /api/embeddings.") from error
        return vectors


def embed_texts(texts: list[str], model: str, cache: VectorCache | None = None, batch_size: int = 32) -> dict[str, np.ndarray]:
    if not texts:
        return {}
    cache = cache or VectorCache()
    unique_texts = list(dict.fromkeys(texts))
    vectors = cache.get_many(model, unique_texts)
    missing = [text for text in unique_texts if text not in vectors]
    if missing:
        timeout = httpx.Timeout(30.0, connect=2.0, read=30.0, write=30.0, pool=2.0)
        added = {}
        try:
            with httpx.Client(timeout=timeout) as client:
                for start in range(0, len(missing), batch_size):
                    batch = missing[start:start + batch_size]
                    raw = _embed_batch(client, model, batch)
                    for text, values in zip(batch, raw):
                        vector = np.asarray(values, dtype=np.float32)
                        if vector.ndim != 1 or not np.isfinite(vector).all():
                            raise OllamaUnavailable("Ollama returned a malformed embedding vector.")
                        norm = float(np.linalg.norm(vector))
                        added[text] = vector / norm if norm else vector
        except OllamaUnavailable:
            raise
        except (ValueError, TypeError) as error:
            raise OllamaUnavailable(f"Ollama returned invalid embeddings: {error}") from error
        cache.put_many(model, added)
        vectors.update(added)
    return vectors


def _search_input(text: str, model: str, task: str) -> str:
    if model.casefold().split(":", 1)[0] == "nomic-embed-text":
        return f"{task}: {text}"
    return text


def embed_search_texts(
    queries: list[str],
    documents: list[str],
    model: str,
) -> tuple[dict[str, np.ndarray], dict[str, np.ndarray]]:
    """Embed query/document pairs with model-specific retrieval task prefixes."""
    query_inputs = {text: _search_input(text, model, "search_query") for text in queries}
    document_inputs = {text: _search_input(text, model, "search_document") for text in documents}
    vectors = embed_texts(
        list(dict.fromkeys([*query_inputs.values(), *document_inputs.values()])),
        model,
    )
    return (
        {text: vectors[embedded_text] for text, embedded_text in query_inputs.items()},
        {text: vectors[embedded_text] for text, embedded_text in document_inputs.items()},
    )


_LAST_MATRIX: tuple[list[Fact], str, np.ndarray] | None = None


def search_vectors(query: str, facts: list[Fact], model: str, k: int = 50) -> list[dict]:
    global _LAST_MATRIX
    if not facts:
        return []
    texts = [fact["text"] for fact in facts]
    expanded_query = expand_query(query)
    queries = [query]
    if expanded_query != query:
        queries.append(expanded_query)
    last = _LAST_MATRIX
    ready = last is not None and last[0] is facts and last[1] == model and len(last[2]) == len(facts)
    # Thousands of fact vectors are read from disk once, then kept while the facts stay the same.
    query_embeddings, document_embeddings = embed_search_texts(queries, [] if ready else texts, model)
    query_vectors = [query_embeddings[text] for text in queries]
    fact_vectors = [last[2][0]] if ready else [document_embeddings[text] for text in texts]
    if any(vector.shape != query_vectors[0].shape for vector in [*query_vectors[1:], *fact_vectors]):
        raise OllamaUnavailable("Ollama returned embeddings with inconsistent dimensions.")
    if ready:
        fact_matrix = last[2]
    else:
        fact_matrix = np.stack(fact_vectors)
        _LAST_MATRIX = (facts, model, fact_matrix)
    scores = np.max(np.stack([fact_matrix @ query_vector for query_vector in query_vectors], axis=1), axis=1)
    hits = [
        {"fact_id": fact["id"], "cosine_raw": float(score)}
        for fact, score in zip(facts, scores)
    ]
    hits.sort(key=lambda hit: (-hit["cosine_raw"], hit["fact_id"]))
    return hits[:max(0, k)]


def precompute_facts(model: str | None = None, store=None) -> None:
    facts = get_facts(store) if store is not None else get_facts()
    embed_search_texts([], [fact["text"] for fact in facts], model or DEFAULT_VECTOR_MODEL)


def _precompute_worker(store=None) -> None:
    try:
        precompute_facts(store=store)
    except OllamaUnavailable as error:
        LOGGER.warning("Ollama fact precompute skipped: %s", error)


def precompute_running() -> bool:
    return _PRECOMPUTE_THREAD is not None and _PRECOMPUTE_THREAD.is_alive()


def start_precompute(store=None) -> threading.Thread:
    """Start startup embedding work once without blocking API startup."""
    global _PRECOMPUTE_THREAD
    with _PRECOMPUTE_LOCK:
        if _PRECOMPUTE_THREAD is None:
            _PRECOMPUTE_THREAD = threading.Thread(
                target=_precompute_worker,
                args=(store,),
                name="proofgraph-vector-precompute",
                daemon=True,
            )
            _PRECOMPUTE_THREAD.start()
        return _PRECOMPUTE_THREAD
