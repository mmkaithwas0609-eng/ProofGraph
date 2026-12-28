"""M4 - numbered database migrations for SQLite and PostgreSQL.

Each file in backend/migrations/ runs once, in name order, and is recorded in
the schema_migrations table:

    0001_tenant_columns.sql            runs on both engines
    0003_row_level_security.postgres.sql   runs on PostgreSQL only
    0004_something.sqlite.sql          runs on SQLite only

Statements are separated by a semicolon at the end of a line. Never edit a
migration that has been merged: add a new numbered file instead.
"""
from __future__ import annotations

import datetime as dt
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parent / "migrations"


def _engine_matches(path: Path, engine: str) -> bool:
    parts = path.name.split(".")
    tag = parts[-2] if len(parts) >= 3 else None   # 0003_x.postgres.sql -> "postgres"
    return tag is None or tag == engine


def pending(applied: set[str], engine: str) -> list[Path]:
    files = sorted(MIGRATIONS.glob("*.sql"))
    return [f for f in files if _engine_matches(f, engine) and f.stem.split(".")[0] not in applied]


def statements(sql: str) -> list[str]:
    body = "\n".join(line for line in sql.splitlines() if not line.strip().startswith("--"))
    parts = (s.strip().rstrip(";").strip() for s in body.split(";\n"))
    return [p for p in parts if p]


def run(con, engine: str) -> list[str]:
    """Apply every pending migration. Returns the versions applied now."""
    con.execute("CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT)")
    if engine == "postgres":
        con.execute("SELECT pg_advisory_lock(4242)")   # two servers starting together run them once
    try:
        applied = {r["version"] for r in con.execute("SELECT version FROM schema_migrations")}
        done = []
        for path in pending(applied, engine):
            version = path.stem.split(".")[0]
            with con:
                for statement in statements(path.read_text(encoding="utf-8")):
                    con.execute(statement)
                con.execute("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
                            (version, dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")))
            done.append(version)
        return done
    finally:
        if engine == "postgres":
            con.execute("SELECT pg_advisory_unlock(4242)")
