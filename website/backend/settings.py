"""M4 - every setting in one place, read from environment variables.

On a laptop, put settings in backend/.env (one NAME=value per line); real
environment variables win over the file. Settings are read on every call, so
tests can change them with monkeypatch.

| Name                 | Default                 | Meaning                                          |
| -------------------- | ----------------------- | ------------------------------------------------ |
| DATASET              | full                    | full = 3,000 records, demo = small demo set      |
| PROOFGRAPH_DATA      | backend/data            | folder for CSVs and the SQLite file              |
| DATABASE_URL         | (empty)                 | PostgreSQL URL; empty = SQLite                   |
| ALLOWED_ORIGINS      | localhost:5173 + app    | comma-separated browser origins allowed by CORS  |
| DEFAULT_TENANT       | default                 | tenant used when a request names none            |
| MAX_UPLOAD_MB        | 10                      | largest import file                              |
| MAX_IMPORT_ROWS      | 20000                   | most rows in one import                          |
"""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

BASE = Path(__file__).resolve().parent
DEFAULT_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "capacitor://localhost",   # the Android / iOS app shell
    "http://localhost",        # Capacitor on Android
)


def _load_env_file(path: Path = BASE / ".env") -> None:
    """Read NAME=value lines into os.environ without overriding real variables."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        os.environ.setdefault(name.strip(), value.strip().strip('"').strip("'"))


_load_env_file()


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


def _list(name: str, default: tuple[str, ...]) -> tuple[str, ...]:
    raw = os.environ.get(name)
    if not raw:
        return default
    return tuple(x.strip() for x in raw.split(",") if x.strip())


@dataclass(frozen=True)
class Settings:
    dataset: str
    database_url: str
    allowed_origins: tuple[str, ...]
    default_tenant: str
    max_upload_mb: int
    max_import_rows: int


def get_settings() -> Settings:
    return Settings(
        dataset=os.environ.get("DATASET", "full").lower(),
        database_url=os.environ.get("DATABASE_URL", ""),
        allowed_origins=_list("ALLOWED_ORIGINS", DEFAULT_ORIGINS),
        default_tenant=os.environ.get("DEFAULT_TENANT", "default"),
        max_upload_mb=_int("MAX_UPLOAD_MB", 10),
        max_import_rows=_int("MAX_IMPORT_ROWS", 20000),
    )
