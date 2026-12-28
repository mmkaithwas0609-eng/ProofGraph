"""W1 - accounts, sessions and the optional write guard."""
from __future__ import annotations

import pytest

import auth

ME = {"name": "Asha Rep", "email": "Asha@Example.in", "password": "long enough"}


@pytest.fixture(autouse=True)
def _fresh_attempts():
    auth._failed.clear()


def _headers(reply):
    return {"Authorization": f"Bearer {reply.json()['token']}"}


def test_sign_up_sign_in_and_out(demo600_client):
    c = demo600_client
    made = c.post("/api/v1/auth/signup", json=ME)
    assert made.status_code == 201 and made.json()["user"] == {"email": "asha@example.in", "name": "Asha Rep", "role": "lead"}
    assert c.post("/api/v1/auth/signup", json=ME).status_code == 409
    signed = c.post("/api/v1/auth/signin", json={"email": ME["email"], "password": ME["password"]})
    assert c.get("/api/v1/auth/me", headers=_headers(signed)).json()["name"] == "Asha Rep"
    c.post("/api/v1/auth/signout", headers=_headers(signed))
    assert c.get("/api/v1/auth/me", headers=_headers(signed)).status_code == 401
    assert c.get("/api/v1/auth/me", headers=_headers(made)).status_code == 200


def test_passwords_and_tokens_are_never_stored_as_typed(demo600_client, demo600_store):
    token = demo600_client.post("/api/v1/auth/signup", json=ME).json()["token"]
    user = dict(demo600_store.con.execute("SELECT * FROM users").fetchone())
    session = dict(demo600_store.con.execute("SELECT * FROM sessions").fetchone())
    assert ME["password"] not in str(user) and token not in str(session)


@pytest.mark.parametrize("change", [{"name": " "}, {"email": "nope"}, {"password": "short"}])
def test_bad_details_are_refused(demo600_client, change):
    reply = demo600_client.post("/api/v1/auth/signup", json={**ME, **change})
    assert reply.status_code == 422 and isinstance(reply.json()["detail"], str)


def test_wrong_passwords_lock_the_address_for_a_while(demo600_client):
    demo600_client.post("/api/v1/auth/signup", json=ME)
    bad = {"email": ME["email"], "password": "wrong password"}
    assert [demo600_client.post("/api/v1/auth/signin", json=bad).status_code for _ in range(6)] == [401] * 5 + [429]


def test_write_guard(demo600_client, monkeypatch):
    c = demo600_client
    alert = c.get("/api/v1/alerts").json()["alerts"][0]
    path = f"/api/v1/alerts/{alert['id']}/resolve"
    monkeypatch.setenv("REQUIRE_SIGN_IN", "1")
    monkeypatch.setenv("SIGNUP_CODE", "marsz")
    assert c.post(path, json={"action": "split"}).status_code == 401
    assert c.get("/api/privacy/person?q=rahul").status_code == 401
    assert c.get("/api/v1/alerts").status_code == 200             # reading stays open
    assert c.post("/api/v1/simulate", json={}).status_code == 200  # changes nothing stored
    assert c.post("/api/v1/auth/signup", json=ME).status_code == 403
    signed = c.post("/api/v1/auth/signup", json={**ME, "code": "marsz"})
    assert c.post(path, json={"action": "split"}, headers=_headers(signed)).status_code == 200
    assert c.get("/api/v1/alerts").json()["history"][0]["resolved_by"] == "Asha Rep"
