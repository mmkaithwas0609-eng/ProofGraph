
from db import PostgresConnection, connect, set_meta


class FakeTransaction:
    def __init__(self, events):
        self.events = events

    def __enter__(self):
        self.events.append("begin")

    def __exit__(self, exc_type, _exc_value, _traceback):
        self.events.append("rollback" if exc_type else "commit")


class FakeCursor:
    def __init__(self, statements):
        self.statements = statements

    def executemany(self, query, parameters):
        self.statements.append((query, list(parameters)))
        return self


class FakePostgres:
    def __init__(self):
        self.statements = []
        self.events = []

    def execute(self, query, parameters=()):
        self.statements.append((query, parameters))
        return self

    def cursor(self):
        return FakeCursor(self.statements)

    def transaction(self):
        return FakeTransaction(self.events)


def test_postgres_connection_translates_sqlite_placeholders_and_upserts_meta():
    raw = FakePostgres()
    con = PostgresConnection(raw)

    with con:
        set_meta(con, "version", "2")
        with con:
            con.execute("UPDATE records SET email = ? WHERE record_id = ?", ("", "R00001"))

    assert raw.statements == [
        (
            "INSERT INTO meta VALUES (%s, %s) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            ("version", "2"),
        ),
        ("UPDATE records SET email = %s WHERE record_id = %s", ("", "R00001")),
    ]
    assert raw.events == ["begin", "begin", "commit", "commit"]


def test_vercel_without_a_database_uses_the_temp_folder(monkeypatch, tmp_path):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setattr("db.tempfile.gettempdir", lambda: str(tmp_path))

    connect("demo600").close()
    assert (tmp_path / "proofgraph" / "proofgraph_demo600.db").exists()
