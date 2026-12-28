"""W1 - create an account, sign in, sign out, and who am I."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

import auth
from api.deps import get_store
from db import Store

router = APIRouter(prefix="/auth")


class SignUpIn(BaseModel):
    name: str = Field(max_length=80)
    email: str = Field(max_length=200)
    password: str = Field(max_length=200)
    code: str = Field("", max_length=100)


class SignInIn(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=200)


@router.get("/config")
def config():
    return {"sign_in_required": auth.required(), "signup_code_needed": bool(auth.signup_code()),
            "min_password": auth.MIN_PASSWORD}


@router.post("/signup", status_code=201)
def signup(body: SignUpIn, store: Store = Depends(get_store)):
    try:
        return auth.sign_up(store, body.name, body.email, body.password, body.code)
    except auth.AuthError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.message) from exc


@router.post("/signin")
def signin(body: SignInIn, store: Store = Depends(get_store)):
    try:
        return auth.sign_in(store, body.email, body.password)
    except auth.AuthError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.message) from exc


@router.post("/signout")
def signout(request: Request, store: Store = Depends(get_store)):
    auth.sign_out(store, auth.bearer(request))
    return {"ok": True}


@router.get("/me")
def me(request: Request, store: Store = Depends(get_store)):
    user = auth.user_for(store, auth.bearer(request))
    if user is None:
        raise HTTPException(status_code=401, detail="Not signed in")
    return user
