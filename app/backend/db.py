"""M4 - SQL storage, the M1 -> M2 record adapter, and the cached engine state.

Local development uses data/proofgraph.db. When DATABASE_URL is set, the same
tables are stored in PostgreSQL for durable deployments. Everything the API
serves is rebuilt from storage at start-up and after every label, erasure or
new dataset.
"""
from __future__ import annotations

import csv
import datetime as dt
import hashlib
import json
import math
import os
import sqlite3
import tempfile
import threading
from collections import Counter
from pathlib import Path

import claims
import generator
import metrics as m1
import migrate
import resolver
from common import pin_district

BASE = Path(__file__).resolve().parent
REAL = "real"   # public Udyam and GeM records, built by build_real.py. No answer key exists for them.
STATIC = BASE / "data"  # lookup tables that ship with the code (aliases, prices)


def data_dir() -> Path:
    """Folder for the dataset and the SQLite file.

    Read on every call, not once at import: pytest imports this module while
    collecting tests, before a test can point PROOFGRAPH_DATA at a temporary
    copy. Reading it once let a test overwrite the shipped records.csv.
    """
    return Path(os.environ.get("PROOFGRAPH_DATA", BASE / "data"))


def dataset_name() -> str:
    return os.environ.get("DATASET", "full").strip().lower()


def on_vercel() -> bool:
    return os.environ.get("VERCEL") == "1"


def database_dir() -> Path:
    """Where SQLite files go. Vercel only lets a function write to /tmp, and forgets it between instances."""
    if on_vercel():
        return Path(tempfile.gettempdir()) / "proofgraph"
    return data_dir()


def sqlite_file(dataset: str | None = None) -> Path:
    """demo600 and real keep their own database files, so switching never erases other local data."""
    name = dataset or dataset_name()
    return database_dir() / (f"proofgraph_{name}.db" if name in ("demo600", REAL) else "proofgraph.db")


def dataset_files(dataset: str | None = None) -> tuple[Path, Path]:
    """records + truth CSVs. DATASET=demo picks the small demo set (used on Vercel),
    falling back to the full set when the demo files are missing."""
    folder, name = data_dir(), dataset or dataset_name()
    if name in ("demo", "demo600"):
        demo = (folder / f"records_{name}.csv", folder / f"truth_{name}.csv")
        if demo[0].exists() and demo[1].exists():
            return demo
    return folder / "records.csv", folder / "truth.csv"

RECORD_COLUMNS = list(generator.RECORD_FIELDS)
DEFAULT_DATASET = {"seed": 10, "records": 3000, "noise": 0.35}  # how the shipped CSVs were made

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
FREE_MAIL = ("gmail.com", "googlemail.com")
ROLE_MAILBOXES = ("accounts", "sales", "info", "admin", "billing")


def _load_json(name: str) -> dict:
    data = json.loads((STATIC / name).read_text(encoding="utf-8"))
    return {k: v for k, v in data.items() if not k.startswith("_")}


ALIASES = _load_json("product_aliases.json")
PRICES = _load_json("prices.json")


# ------------------------------------------------------------------ storage

SCHEMA = f"""
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS records ({", ".join(c + " TEXT" for c in RECORD_COLUMNS)}, PRIMARY KEY (record_id));
CREATE TABLE IF NOT EXISTS truth (record_id TEXT PRIMARY KEY, company_id TEXT);
CREATE TABLE IF NOT EXISTS labels (a_id TEXT, b_id TEXT, label TEXT, created_at TEXT, PRIMARY KEY (a_id, b_id));
CREATE TABLE IF NOT EXISTS receipts (receipt_id TEXT PRIMARY KEY, time TEXT, person_key TEXT,
                                     records_changed INTEGER, fields_erased TEXT);
CREATE TABLE IF NOT EXISTS accounts (account_id TEXT PRIMARY KEY, legal_name TEXT, district TEXT,
                                     records INTEGER, identity_state TEXT, confidence REAL,
                                     stage TEXT, lifetime_value_inr INTEGER);
"""


class PostgresConnection:
    """Keep the small sqlite-style connection API used by this module."""

    def __init__(self, connection) -> None:
        self._connection = connection
        self._lock = threading.RLock()
        self._transactions = []

    def execute(self, query: str, parameters=()):
        with self._lock:
            return self._connection.execute(query.replace("?", "%s"), parameters)

    def executemany(self, query: str, parameters):
        with self._lock:
            cursor = self._connection.cursor()
            return cursor.executemany(query.replace("?", "%s"), parameters)

    def __enter__(self):
        self._lock.acquire()
        try:
            transaction = self._connection.transaction()
            transaction.__enter__()
            self._transactions.append(transaction)
        except Exception:
            self._lock.release()
            raise
        return self

    def __exit__(self, exc_type, exc_value, traceback):
        transaction = self._transactions.pop()
        try:
            return transaction.__exit__(exc_type, exc_value, traceback)
        finally:
            self._lock.release()


class RealDataError(RuntimeError):
    """The real public dataset is missing or unusable; callers fall back to synthetic data."""


def connect(dataset: str | None = None) -> sqlite3.Connection | PostgresConnection:
    # The real set is public and rebuilt from its CSV, so it always has its own SQLite file.
    database_url = "" if (dataset or dataset_name()) == REAL else os.environ.get("DATABASE_URL")
    if database_url:
        import psycopg
        from psycopg.rows import dict_row

        raw_connection = psycopg.connect(
            database_url,
            row_factory=dict_row,
            autocommit=True,
            connect_timeout=10,
            prepare_threshold=None,
        )
        con = PostgresConnection(raw_connection)
        for statement in SCHEMA.split(";"):
            if statement.strip():
                con.execute(statement)
        migrate.run(con, "postgres")
        return con

    folder = database_dir()
    folder.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(sqlite_file(dataset), check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.executescript(SCHEMA)
    migrate.run(con, "sqlite")
    return con


def _read_csv(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def load_dataset(con: sqlite3.Connection | PostgresConnection, records: list[dict], truth: list[dict], info: dict) -> None:
    """Replace the dataset. Labels and receipts belong to the old data, so they go too."""
    with con:
        for table in ("records", "truth", "labels", "receipts", "accounts", "alerts"):
            con.execute(f"DELETE FROM {table}")
        insert_records(con, records)
        con.executemany("INSERT INTO truth (record_id, company_id) VALUES (?, ?)",
                        [(t["record_id"], t["company_id"]) for t in truth])
        old = con.execute("SELECT value FROM meta WHERE key = 'version'").fetchone()
        version = int(old["value"]) + 1 if old else 1
        for key, value in {**info, "receipt_counter": 0, "version": version}.items():
            set_meta(con, key, str(value))


def insert_records(con, records: list[dict]) -> None:
    """Insert rows naming every column, so new columns (tenant_id, ...) keep their defaults."""
    con.executemany(
        f"INSERT INTO records ({', '.join(RECORD_COLUMNS)}) VALUES ({', '.join('?' for _ in RECORD_COLUMNS)})",
        [[str(r.get(c) or "") for c in RECORD_COLUMNS] for r in records],
    )


def read_real() -> tuple[list[dict], str]:
    """The real records and a fingerprint of the file, or RealDataError."""
    path = data_dir() / "records_real.csv"
    try:
        raw = path.read_bytes()
        rows = _read_csv(path)
    except (OSError, UnicodeDecodeError, csv.Error) as error:
        raise RealDataError(f"The real dataset file could not be read ({type(error).__name__}).") from error
    if not rows or not set(RECORD_COLUMNS) <= set(rows[0]):
        raise RealDataError("The real dataset file is empty or has the wrong columns.")
    return rows, hashlib.sha256(raw).hexdigest()


def load_real(con, force: bool = False) -> None:
    """Load the real records on first use, and again whenever build_real.py has made a new file."""
    rows, fingerprint = read_real()
    if not force and meta(con, "fingerprint") == fingerprint:
        return
    load_dataset(con, rows, [], {"records": len(rows), "fingerprint": fingerprint})


def load_csv_if_empty(con: sqlite3.Connection | PostgresConnection, dataset: str | None = None) -> None:
    with con:
        if isinstance(con, PostgresConnection):
            con.execute("LOCK TABLE records IN EXCLUSIVE MODE")
        count = con.execute("SELECT COUNT(*) AS record_count FROM records").fetchone()["record_count"]
        if count == 0:
            records_csv, truth_csv = dataset_files(dataset)
            records = _read_csv(records_csv)
            info = DEFAULT_DATASET if records_csv.name == "records.csv" else {**DEFAULT_DATASET, "records": len(records)}
            load_dataset(con, records, _read_csv(truth_csv), info)


def set_meta(con: sqlite3.Connection | PostgresConnection, key: str, value: str) -> None:
    con.execute(
        "INSERT INTO meta VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        (key, value),
    )


def meta(con: sqlite3.Connection | PostgresConnection, key: str, default=None):
    row = con.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else default


# ------------------------------------------------------------------ adapter

def adapt(row: dict, as_of: dt.date) -> dict:
    """One M1 CSV row -> the record shape M2's resolver and claims expect."""
    rtype = "job" if row["record_type"] == "job_post" else row["record_type"]
    email = (row.get("email") or "").strip().lower()
    product = (row.get("product") or "").strip()
    try:
        days_ago = max(0, (as_of - dt.date.fromisoformat(row["interaction_date"])).days)
    except (KeyError, ValueError):
        days_ago = 0
    return {
        "record_id": row["record_id"],
        "type": rtype,
        "name": row.get("company_name") or "",
        "gstin": (row.get("gstin") or "").strip().upper(),
        "pan": (row.get("pan") or "").strip().upper(),
        "phone": row.get("phone") or "",
        "email": email,
        "pin": row.get("pin") or "",
        "ip": row.get("ip_address") or "",
        "logged_in": rtype == "session" and bool(email) and not email.endswith(FREE_MAIL),
        "days_ago": days_ago,
        "origin_id": row.get("source_id") or row["record_id"],
        "items": [ALIASES.get(product, product)] if product and rtype in ("order", "session") else [],
        "detail": product if rtype in ("udyam", "tender") else "",
        "district": row.get("district") or "",
        "state": row.get("state") or "",
    }


def order_value(record: dict) -> int:
    """Synthetic order value: unit price x a quantity fixed by the record id."""
    qty = 1 + int(hashlib.md5(record["record_id"].encode()).hexdigest(), 16) % 4
    return sum(PRICES.get(item, 2000) for item in record["items"]) * qty


def person_of(email: str) -> str | None:
    """A readable name for a personal mailbox; None for role mailboxes like accounts@."""
    if not email or "@" not in email:
        return None
    local, domain = email.split("@", 1)
    if local in ROLE_MAILBOXES:
        return None
    if domain in FREE_MAIL:
        words = [w for w in "".join(c if c.isalpha() else " " for c in local).split() if w]
        return " ".join(w.capitalize() for w in words) or local
    return f"Web user {local} ({domain})"


def person_key(email: str) -> str:
    return "P_" + hashlib.md5(email.encode()).hexdigest()[:6].upper()


# ------------------------------------------------------------------ identity

def _probability(a: dict, b: dict) -> float:
    score, _, _, blocked = resolver.evidence(a, b)
    return 0.0 if blocked else resolver._prob(score)


def identity(account: dict, labels: dict) -> tuple[str, float | None]:
    """Identity confidence = the weakest record's best link inside the account.
    A single-record account takes that record's source reliability."""
    core = account["records"]
    if not core:
        return "Unknown", None
    if len(core) == 1:
        conf = claims._meta(core[0])[0]
    else:
        best_links = []
        for a in core:
            best = 0.0
            for b in core:
                if a is b:
                    continue
                label = resolver._label_between(labels, a["record_id"], b["record_id"])
                best = max(best, 0.99 if label == "same" else _probability(a, b))
            best_links.append(best)
        conf = min(best_links)
    state = "Confirmed" if conf >= 0.85 else "Probable" if conf >= 0.5 else "Unknown"
    return state, round(conf, 3)


def district_of(account: dict) -> str | None:
    votes = Counter(r["district"] for r in account["records"] + account["signals"] if r.get("district"))
    return votes.most_common(1)[0][0] if votes else None


def pin_area(pin: str, rows: list[dict]) -> str | None:
    """District for a PIN: M2's table first (one wrong digit allowed), then the dataset's own rows."""
    info = pin_district(pin)
    if info:
        return info["district"]
    votes = Counter(r["district"] for r in rows if r.get("pin") == pin and r.get("district"))
    return votes.most_common(1)[0][0] if votes else None


def display_name(account: dict) -> str | None:
    """Cleanest spelling of the company's name for screens (M2 picks the first record by id,
    which can carry noise such as 'M/s', ALL CAPS or a typo). Prefer GST registry records,
    then the spelling seen most often, without 'M/s' and not in capitals."""
    counts = Counter()
    for r in account["records"]:
        if r["name"]:
            counts[r["name"]] += 2 if r["type"] == "gst" else 1   # registry spelling counts double
    if not counts:
        return None
    return min(counts, key=lambda n: (n.lower().startswith("m/s"), n.isupper(), -counts[n], len(n), n))


# ------------------------------------------------------------------ fast scoring

def _pairs(n: int) -> int:
    return n * (n - 1) // 2


def fast_evaluate(rows: list[dict], truth: list[dict], prediction: dict, max_errors: int = 40) -> dict:
    """Same numbers as M1's metrics.evaluate(), counted per group instead of per pair.

    M1 compares every pair of identity records (2.6 million pairs at 3,000 records);
    here we count pairs inside each (predicted group, true company) overlap, which is
    exact and takes milliseconds. Example error pairs are listed, capped at max_errors.
    """
    company = {t["record_id"]: t["company_id"] for t in truth}
    ident = sorted(r["record_id"] for r in rows
                   if str(r.get("record_type", "")).lower() in m1.IDENTITY_RECORD_TYPES and r["record_id"] in company)
    by_pred, by_true, both = {}, {}, Counter()
    for rid in ident:
        p, t = prediction.get(rid, "solo-" + rid), company[rid]
        by_pred.setdefault(p, []).append(rid)
        by_true.setdefault(t, []).append(rid)
        both[(p, t)] += 1
    tp = sum(_pairs(n) for n in both.values())
    predicted = sum(_pairs(len(v)) for v in by_pred.values())
    true_pairs = sum(_pairs(len(v)) for v in by_true.values())
    fp, fn = predicted - tp, true_pairs - tp
    errors = []
    for members in by_pred.values():          # wrong merges: one group, two companies
        for i, a in enumerate(members):
            for b in members[i + 1:]:
                if company[a] != company[b] and len(errors) < max_errors:
                    errors.append({"kind": "wrong_merge", "a": a, "b": b})
    for members in by_true.values():          # missed: one company, two groups
        for i, a in enumerate(members):
            for b in members[i + 1:]:
                if prediction.get(a) != prediction.get(b) and len(errors) < max_errors:
                    errors.append({"kind": "missed", "a": a, "b": b})
    return {
        "identity_records": len(ident), "true_pairs": true_pairs, "tp": tp, "fp": fp, "fn": fn,
        "match_rate": round(tp / true_pairs, 6) if true_pairs else 1.0,
        "false_merge_rate": round(fp / predicted, 6) if predicted else 0.0,
        "errors": errors,
    }


def review_queue(recs: list[dict], labels: dict, account_of: dict) -> list[dict]:
    """M2's review_queue(), reusing accounts we already resolved instead of resolving twice.
    Same rules, same order; see resolver.review_queue."""
    signal = [resolver._is_signal(r) for r in recs]
    queue = []
    for i, j in sorted(resolver._candidate_pairs(recs)):
        if signal[i] or signal[j]:
            continue
        a, b = recs[i], recs[j]
        if resolver._label_between(labels, a["record_id"], b["record_id"]):
            continue
        if account_of.get(a["record_id"]) == account_of.get(b["record_id"]):
            continue
        info = resolver._evidence_info(a, b)
        if info["blocked"] or info["probability"] < 0.50:
            continue
        if info["probability"] >= 0.90 and info["points"] >= 2:
            continue
        lo, hi = (a, b) if str(a["record_id"]) <= str(b["record_id"]) else (b, a)
        queue.append({
            "a": {"record_id": lo["record_id"], "type": lo["type"], "summary": resolver._summary(lo)},
            "b": {"record_id": hi["record_id"], "type": hi["type"], "summary": resolver._summary(hi)},
            "probability": round(info["probability"], 4), "points": info["points"],
            "evidence": {"strong": info["strong"], "weak": info["weak"], "against": info["against"]},
        })
    queue.sort(key=lambda q: (-q["probability"], str(q["a"]["record_id"]), str(q["b"]["record_id"])))
    return queue


def benchmark() -> dict:
    """Accuracy and learned weights measured on demo600, saved by eval/save_benchmark.py."""
    return json.loads((STATIC / "benchmark_demo600.json").read_text(encoding="utf-8"))


# ------------------------------------------------------------------ cached state

class Store:
    """Everything the API reads, rebuilt in one place so every screen agrees."""

    def __init__(self, dataset: str | None = None) -> None:
        self.lock = threading.RLock()
        self.dataset = dataset or dataset_name()
        self.con = connect(self.dataset)
        self.revision = 0   # goes up on every rebuild; ai/ modules cache their results against it
        if self.dataset == REAL:
            load_real(self.con)
        else:
            load_csv_if_empty(self.con, self.dataset)
        self.rebuild()

    @property
    def is_real(self) -> bool:
        return self.dataset == REAL

    def reset_real(self) -> None:
        """Put the public records back; uploads, labels and receipts are removed."""
        with self.lock:
            load_real(self.con, force=True)
            self.rebuild()

    # -- rebuild ---------------------------------------------------------
    def rebuild(self) -> None:
        with self.lock:
            con = self.con
            self.rows = [dict(r) for r in con.execute("SELECT * FROM records ORDER BY record_id")]
            self.truth = [dict(r) for r in con.execute("SELECT * FROM truth ORDER BY record_id")]
            self.labels = {(r["a_id"], r["b_id"]): r["label"] for r in con.execute("SELECT * FROM labels")}
            dates = [r["interaction_date"] for r in self.rows if r["interaction_date"]]
            self.as_of = (max(dt.date.fromisoformat(d) for d in dates) + dt.timedelta(days=1)) if dates else dt.date.today()
            self.recs = [adapt(r, self.as_of) for r in self.rows]
            self.rec_by_id = {r["record_id"]: r for r in self.recs}

            self.accounts = resolver.resolve(self.recs, self.labels)
            self.by_id = {a["account_id"]: a for a in self.accounts}
            self.account_of = {}
            self.info = {}
            for acc in self.accounts:
                acc["legal_name"] = display_name(acc) or acc["legal_name"]
                for r in acc["records"] + acc["signals"]:
                    self.account_of[r["record_id"]] = acc["account_id"]
                state, conf = identity(acc, self.labels)
                orders = [r for r in acc["records"] if r["type"] == "order"]
                self.info[acc["account_id"]] = {
                    "identity_state": state,
                    "confidence": conf,
                    "district": district_of(acc),
                    "value": sum(order_value(r) for r in orders),
                    "last_order_days": min((r["days_ago"] for r in orders), default=None),
                    "is_lead": not any(r["type"] in ("order", "enquiry", "session") for r in acc["records"] + acc["signals"]),
                }

            self.review = review_queue(self.recs, self.labels, self.account_of)
            self.metrics = self._metrics()
            self._save_accounts()
            self.revision += 1

    def _metrics(self) -> dict:
        if self.is_real:   # no answer key exists for real companies, so never invent a score for them
            return {**benchmark()["metrics"], "errors": [], "measured_on": "demo600"}
        prediction = {rid: aid for rid, aid in self.account_of.items()}
        for r in self.rows:  # anything the resolver left out stands alone
            prediction.setdefault(r["record_id"], "solo-" + r["record_id"])
        ours = fast_evaluate(self.rows, self.truth, prediction)
        # The naive baseline only depends on the dataset, and M1's naive_resolve compares
        # every pair of names (about 10 s at 3,000 records), so it is computed once per dataset.
        version = meta(self.con, "version", "0")
        if getattr(self, "_naive_version", None) != version:
            saved = meta(self.con, "naive_json")
            cached = json.loads(saved) if saved else None
            if cached and cached.get("version") == version:
                self._naive = cached["result"]          # saved in SQLite: quick restarts
            else:
                self._naive = fast_evaluate(self.rows, self.truth, m1.naive_resolve(self.rows))
                with self.con:
                    set_meta(self.con, "naive_json", json.dumps({"version": version, "result": self._naive}))
            self._naive_version = version
        naive = self._naive
        queued = {(q["a"]["record_id"], q["b"]["record_id"]) for q in self.review}
        errors = []
        for err in sorted(ours["errors"], key=lambda e: (e["kind"] != "wrong_merge", e["a"], e["b"]))[:40]:
            a, b = self.rec_by_id[err["a"]], self.rec_by_id[err["b"]]
            score, points, reasons, blocked = resolver.evidence(a, b)
            pair = tuple(sorted((err["a"], err["b"])))
            errors.append({
                "kind": err["kind"], "a": err["a"], "b": err["b"], "evidence": reasons,
                "points": points, "probability": round(0.0 if blocked else resolver._prob(score), 3),
                "in_review_queue": pair in queued,
            })
        def side(r: dict) -> dict:
            return {k: r[k] for k in ("match_rate", "false_merge_rate", "tp", "fp", "fn")}

        return {
            "identity_records": ours["identity_records"],
            "true_pairs": ours["true_pairs"],
            "proofgraph": side(ours),
            "naive": side(naive),
            "errors": errors,
        }

    def _save_accounts(self) -> None:
        with self.con:
            self.con.execute("DELETE FROM accounts")
            self.con.executemany(
                "INSERT INTO accounts (account_id, legal_name, district, records, identity_state, confidence,"
                " stage, lifetime_value_inr) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                [
                    (a["account_id"], a["legal_name"], self.info[a["account_id"]]["district"],
                     len(a["records"]) + len(a["signals"]), self.info[a["account_id"]]["identity_state"],
                     self.info[a["account_id"]]["confidence"], claims.stage(a), self.info[a["account_id"]]["value"])
                    for a in self.accounts
                ],
            )

    # -- writes ------------------------------------------------------------
    def add_label(self, a_id: str, b_id: str, label: str) -> None:
        self.add_labels([((a_id, b_id), label)])

    def add_labels(self, pairs: list[tuple[tuple[str, str], str]]) -> None:
        """Save several rep labels, then rebuild once."""
        with self.lock:
            with self.con:
                for (a_id, b_id), label in pairs:
                    self.labels = resolver.review_label(self.labels, a_id, b_id, label)
                    key = tuple(sorted((a_id, b_id)))
                    self.con.execute("DELETE FROM labels WHERE (a_id=? AND b_id=?) OR (a_id=? AND b_id=?)", (a_id, b_id, b_id, a_id))
                    self.con.execute("INSERT INTO labels (a_id, b_id, label, created_at) VALUES (?, ?, ?, ?)",
                                     (*key, label, dt.datetime.now(IST).isoformat()))
            self.rebuild()

    def regenerate(self, seed: int, companies: int, noise: float, records_wanted: int | None = None) -> dict:
        with self.lock:
            # A new dataset lives in the database only; the shipped CSVs are never overwritten.
            records, truth = generator.make_dataset(seed, companies, noise, output_dir=None,
                                                    records_wanted=records_wanted)
            companies = len({t["company_id"] for t in truth if t["company_id"].startswith("C")})
            load_dataset(self.con, records, truth, {"seed": seed, "companies": companies, "noise": noise,
                                                    "records": len(records)})
            self.rebuild()
            return {"ok": True, "records": len(self.rows), "accounts": len(self.accounts),
                    "dataset_seed": seed, "companies": companies, "noise": noise,
                    "match_rate": self.metrics["proofgraph"]["match_rate"],
                    "false_merge_rate": self.metrics["proofgraph"]["false_merge_rate"]}

    def add_records(self, records: list[dict], *, file_name: str, file_format: str, record_type: str,
                    rows_in: int, rows_skipped: int) -> dict:
        """Add cleaned rows from an uploaded file (see importers/). Each gets an id IMP000001...
        and a source_id pointing at its file and line, then everything is resolved again."""
        with self.lock:
            n = int(meta(self.con, "import_counter", 0)) + 1
            import_id = f"IMP-{n:04d}"
            start = int(meta(self.con, "imported_records", 0))
            rows = []
            for i, rec in enumerate(records, start=1):
                rows.append({**rec, "record_id": f"IMP{start + i:06d}", "source_id": f"{import_id}:{i}"})
            with self.con:
                insert_records(self.con, rows)
                self.con.execute(
                    "INSERT INTO imports (import_id, file_name, format, record_type, rows_in, rows_added,"
                    " rows_skipped, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (import_id, file_name, file_format, record_type, rows_in, len(rows), rows_skipped,
                     dt.datetime.now(IST).isoformat(timespec="seconds")))
                set_meta(self.con, "import_counter", str(n))
                set_meta(self.con, "imported_records", str(start + len(rows)))
            self.rebuild()
            return {"import_id": import_id, "record_ids": [r["record_id"] for r in rows]}

    def imports(self) -> list[dict]:
        return [dict(r) for r in self.con.execute("SELECT * FROM imports ORDER BY import_id DESC")]

    def next_receipt(self) -> str:
        n = int(meta(self.con, "receipt_counter", 0)) + 1
        with self.con:
            set_meta(self.con, "receipt_counter", str(n))
        return f"DPDP-{n:06d}"


def round_floats(value, digits: int = 3):
    """Round every float in a nested structure (keeps JSON small and readable)."""
    if isinstance(value, float):
        return round(value, digits) if math.isfinite(value) else None
    if isinstance(value, dict):
        return {k: round_floats(v, digits) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [round_floats(v, digits) for v in value]
    return value
