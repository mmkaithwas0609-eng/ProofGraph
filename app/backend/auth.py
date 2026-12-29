"""W1 - sign-in for the website: accounts, sessions and the optional write guard.

Reading is always open, so judges and the reps' app need no account. Writing (labels,
uploads, erasures, alert decisions) is open by default for the demo. For a shared
deployment set these in backend/.env or the host's environment:

| Name            | Default | Meaning                                                      |
| --------------- | ------- | ------------------------------------------------------------ |
| REQUIRE_SIGN_IN | 0       | 1 = every write, and finding a person, needs a signed-in user |
| SIGNUP_CODE     | (empty) | when set, creating an account needs this code                 |
"""
from __future__ import annotations

import datetime as dt
import hashlib
import hmac
import os
import re
import secrets
import time

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

SESSION_DAYS = 7
MIN_PASSWORD = 8
TRIES, TRY_WINDOW = 5, 300        # five wrong passwords lock an address for five minutes
_failed: dict[str, list[float]] = {}


class AuthError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status, self.message = status, message


def required() -> bool:
    return os.environ.get("REQUIRE_SIGN_IN", "0").strip().lower() in ("1", "true", "yes")


def signup_code() -> str:
    return os.environ.get("SIGNUP_CODE", "").strip()


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"{salt.hex()}${_scrypt(password, salt).hex()}"


def check_password(password: str, stored: str) -> bool:
    salt, _, digest = stored.partition("$")
    return hmac.compare_digest(_scrypt(password, bytes.fromhex(salt)).hex(), digest)


_DUMMY = hash_password("no such account")   # so an unknown address takes as long as a wrong password


def _now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _start_session(store, email: str) -> str:
    token = secrets.token_urlsafe(32)
    with store.con:
        store.con.execute("DELETE FROM sessions WHERE expires_at < ?", (_now().isoformat(),))
        store.con.execute("INSERT INTO sessions (token_hash, email, expires_at) VALUES (?, ?, ?)",
                          (_token_hash(token), email, (_now() + dt.timedelta(days=SESSION_DAYS)).isoformat()))
    return token


def _public(row) -> dict:
    return {"email": row["email"], "name": row["name"], "role": row["role"]}


def sign_up(store, name: str, email: str, password: str, code: str = "") -> dict:
    name, email = " ".join(name.split()), email.strip().lower()
    if len(name) < 2:
        raise AuthError(422, "Enter your name.")
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", email):
        raise AuthError(422, "Enter a valid email address.")
    if len(password) < MIN_PASSWORD:
        raise AuthError(422, f"Use at least {MIN_PASSWORD} characters in the password.")
    if signup_code() and not hmac.compare_digest(signup_code().encode(), code.strip().encode()):
        raise AuthError(403, "That sign-up code is not right. Ask your team lead for it.")
    hashed = hash_password(password)
    with store.lock:
        if store.con.execute("SELECT email FROM users WHERE email = ?", (email,)).fetchone():
            raise AuthError(409, "There is already an account with this email. Sign in instead.")
        first = store.con.execute("SELECT COUNT(*) AS n FROM users").fetchone()["n"] == 0
        role = "lead" if first else "rep"
        with store.con:
            store.con.execute("INSERT INTO users (email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
                              (email, name, role, hashed, _now().isoformat()))
        return {"token": _start_session(store, email), "user": {"email": email, "name": name, "role": role}}


def sign_in(store, email: str, password: str) -> dict:
    email = email.strip().lower()
    recent = [t for t in _failed.get(email, []) if time.monotonic() - t < TRY_WINDOW]
    if len(recent) >= TRIES:
        raise AuthError(429, "Too many wrong passwords. Try again in 5 minutes.")
    with store.lock:
        row = store.con.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    if not check_password(password, row["password_hash"] if row else _DUMMY) or not row:
        _failed[email] = [*recent, time.monotonic()]
        raise AuthError(401, "The email or password is not right.")
    _failed.pop(email, None)
    with store.lock:
        return {"token": _start_session(store, email), "user": _public(row)}


def sign_out(store, token: str) -> None:
    with store.lock, store.con:
        store.con.execute("DELETE FROM sessions WHERE token_hash = ?", (_token_hash(token),))


def bearer(request: Request) -> str:
    kind, _, token = request.headers.get("authorization", "").partition(" ")
    return token.strip() if kind.lower() == "bearer" else ""


def user_for(store, token: str) -> dict | None:
    if not token:
        return None
    with store.lock:
        row = store.con.execute(
            "SELECT u.email, u.name, u.role FROM sessions s JOIN users u ON u.email = s.email"
            " WHERE s.token_hash = ? AND s.expires_at > ?", (_token_hash(token), _now().isoformat())).fetchone()
    return _public(row) if row else None


# Writes that change nothing stored: the simulator runs in memory.
OPEN_POSTS = ("/api/v1/auth/", "/api/v1/simulate")
PRIVATE_READS = ("/api/privacy/person",)


async def guard(request: Request, call_next):
    """Middleware: when REQUIRE_SIGN_IN is on, refuse writes without a valid session."""
    path = request.url.path
    writes = request.method in ("POST", "PUT", "PATCH", "DELETE") and not path.startswith(OPEN_POSTS)
    if required() and (writes or path.startswith(PRIVATE_READS)):
        user = await run_in_threadpool(user_for, request.app.state.store, bearer(request))
        if user is None:
            return JSONResponse({"detail": "Sign in to do this."}, status_code=401)
    return await call_next(request)
