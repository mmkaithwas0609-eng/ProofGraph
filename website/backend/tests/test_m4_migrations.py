"""M4 (C2) - migrations run once, in order, and add tenant_id to every data table."""
import sqlite3

import migrate


def _fresh():
    con = sqlite3.connect(":memory:")
    con.row_factory = sqlite3.Row
    import db
    con.executescript(db.SCHEMA)
    return con


def test_migrations_run_once_and_are_recorded():
    con = _fresh()
    first = migrate.run(con, "sqlite")
    assert first[:2] == ["0001_tenant_columns", "0002_imports"]
    assert migrate.run(con, "sqlite") == []
    for table in ("records", "truth", "labels", "receipts", "accounts"):
        cols = {r["name"] for r in con.execute(f"PRAGMA table_info({table})")}
        assert "tenant_id" in cols


def test_engine_specific_files_are_filtered(tmp_path, monkeypatch):
    (tmp_path / "0001_a.sql").write_text("SELECT 1;\n")
    (tmp_path / "0002_b.postgres.sql").write_text("SELECT 2;\n")
    (tmp_path / "0003_c.sqlite.sql").write_text("SELECT 3;\n")
    monkeypatch.setattr(migrate, "MIGRATIONS", tmp_path)
    assert [p.name for p in migrate.pending(set(), "sqlite")] == ["0001_a.sql", "0003_c.sqlite.sql"]
    assert [p.name for p in migrate.pending({"0001_a"}, "postgres")] == ["0002_b.postgres.sql"]


def test_statement_splitter_ignores_comments():
    sql = "-- note\nCREATE TABLE a (x INT);\n-- another\nCREATE TABLE b (y INT);\n"
    assert migrate.statements(sql) == ["CREATE TABLE a (x INT)", "CREATE TABLE b (y INT)"]
