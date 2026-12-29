"""W1 - learned weights for the match score (logistic regression, numpy only).

The hand-set rules decide every merge. This model answers one question for the
Scoring Lab and the alerts: which weights would the labelled pairs choose?

It minimises log loss plus an L2 penalty (Newton's method) over the same clues
the rules use:

    L(w) = -sum(y log p + (1 - y) log(1 - p)) + lambda * |w|^2

Labels are the synthetic answer key plus every rep tap. Companies, not pairs,
are split into train and test, so no company appears on both sides.
"""
from __future__ import annotations

import hashlib
import math

import numpy as np

import resolver

# Clues the model may use. Two are left out on purpose:
#   pan_conflict  blocks a merge outright in both modes, so there is nothing to learn;
#   ip            the synthetic data gives most companies their own address, so a model would
#                 lean on it heavily. Real offices share addresses, and uploads carry none.
FEATURES = ("gstin", "pan", "login", "exact_name", "phone", "domain", "name_96", "name_90",
            "name_low", "pin", "district")
LAMBDA = 0.1
TEST_SHARE = 0.3
MAX_PAIRS = 40_000


def _is_test(company: str) -> bool:
    return int(hashlib.md5(company.encode()).hexdigest(), 16) % 100 < TEST_SHARE * 100


def _row(info: dict) -> list[float]:
    fired = {p["clue"] for p in info["parts"]}
    return [1.0 if f in fired else 0.0 for f in FEATURES]


def fit(x: np.ndarray, y: np.ndarray, lam: float = LAMBDA, steps: int = 60) -> np.ndarray:
    """Newton's method on the penalised log loss. The intercept is not penalised."""
    x1 = np.hstack([np.ones((len(x), 1)), x])
    penalty = np.full(x1.shape[1], 2.0 * lam)
    penalty[0] = 1e-6
    w = np.zeros(x1.shape[1])
    for _ in range(steps):
        p = 1.0 / (1.0 + np.exp(-np.clip(x1 @ w, -35, 35)))
        gradient = x1.T @ (p - y) + penalty * w
        hessian = (x1 * (p * (1 - p))[:, None]).T @ x1 + np.diag(penalty)
        step = np.linalg.solve(hessian, gradient)
        size = float(np.abs(step).max())
        w -= step if size <= 5 else step * (5 / size)   # cap a step so early ones cannot overshoot
        if size < 1e-6:
            break
    return w


def _probabilities(w: np.ndarray, x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(w[0] + x @ w[1:], -35, 35)))


def _quality(p: np.ndarray, y: np.ndarray) -> dict:
    said = p >= 0.5
    tp, fp, fn = int((said & (y == 1)).sum()), int((said & (y == 0)).sum()), int((~said & (y == 1)).sum())
    q = np.clip(p, 1e-12, 1 - 1e-12)
    return {
        "pairs": int(len(y)),
        "precision": round(tp / (tp + fp), 4) if tp + fp else None,
        "recall": round(tp / (tp + fn), 4) if tp + fn else None,
        "log_loss": round(float(-(y * np.log(q) + (1 - y) * np.log(1 - q)).mean()), 4),
    }


def train(store) -> dict | None:
    """Fit on this store's labelled pairs. None when there are too few of either kind."""
    company = {t["record_id"]: t["company_id"] for t in store.truth}
    recs = store.recs
    rows, answers, held_out = [], [], []
    for i, j in sorted(resolver._candidate_pairs(recs)):
        a, b = recs[i], recs[j]
        if resolver._is_signal(a) or resolver._is_signal(b):
            continue
        ca, cb = company.get(a["record_id"]), company.get(b["record_id"])
        label = resolver._label_between(store.labels, a["record_id"], b["record_id"])
        if label:
            y = 1.0 if label == "same" else 0.0
        elif ca and cb:
            y = 1.0 if ca == cb else 0.0
        else:
            continue   # an uploaded row that nobody has labelled
        info = resolver._evidence_info(a, b)
        if info["blocked"]:
            continue
        sides = {_is_test(ca or a["record_id"]), _is_test(cb or b["record_id"])}
        if len(sides) == 2:
            continue   # one company on each side of the split: use it for neither
        rows.append(_row(info))
        answers.append(y)
        held_out.append(sides.pop())
        if len(rows) >= MAX_PAIRS:
            break
    x, y, test = np.array(rows), np.array(answers), np.array(held_out, dtype=bool)
    if len(y) < 40 or y[~test].sum() < 10 or (1 - y[~test]).sum() < 10:
        return None
    w = fit(x[~test], y[~test])
    seen = x[~test].sum(axis=0) if (~test).any() else np.zeros(len(FEATURES))
    return {
        "intercept": float(w[0]),
        "weights": {f: float(v) for f, v in zip(FEATURES, w[1:])},
        "seen": {f: int(n) for f, n in zip(FEATURES, seen)},
        "train_pairs": int((~test).sum()),
        "test": _quality(_probabilities(w, x[test]), y[test]) if test.any() else None,
        "lambda": LAMBDA,
        "rep_labels": len(store.labels),
    }


def model(store) -> dict | None:
    """The current model, trained once per change to the data. Real records have no answer key to learn from."""
    if getattr(store, "is_real", False):
        return None
    with store.lock:
        cached = getattr(store, "_learned", None)
        if cached is None or cached[0] != store.revision:
            cached = (store.revision, train(store))
            store._learned = cached
        return cached[1]


def shown(store) -> dict | None:
    """The model the Scoring Lab displays: for real records, the one learned on the synthetic test set."""
    if getattr(store, "is_real", False):
        from db import benchmark
        return benchmark()["learned"]
    return model(store)


def score(learned: dict, info: dict) -> tuple[float, float]:
    """(z, p) of one pair under the learned weights."""
    z = learned["intercept"] + sum(learned["weights"].get(p["clue"], 0.0) for p in info["parts"])
    return z, 1.0 / (1.0 + math.exp(-max(-35.0, min(35.0, z))))
