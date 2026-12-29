"""Tests for backend/resolver.py — evidence, resolve, review helpers."""
import os
import random
import string
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from common import gst_check
from resolver import evidence, resolve, review_label, review_queue


# ----------------------------------------------------------------- fixtures

def make_gstin(state, pan):
    """Build a valid GSTIN for a 10-char PAN (check digit via mod-36)."""
    base = state + pan + "1Z"
    total = 0
    for i, c in enumerate(base):
        code = int(c) if c.isdigit() else ord(c) - ord("A") + 10
        product = code * (1 if i % 2 == 0 else 2)
        total += product // 36 + product % 36
    check = (36 - total % 36) % 36
    digit = str(check) if check < 10 else chr(ord("A") + check - 10)
    gstin = base + digit
    assert gst_check(gstin), gstin
    return gstin


def rec(rid, **kw):
    r = {"record_id": rid}
    r.update(kw)
    return r


def account_with(accounts, rid):
    for acc in accounts:
        if rid in acc["record_ids"]:
            return acc
    return None


def same_account(accounts, x, y):
    return any(x in a["record_ids"] and y in a["record_ids"] for a in accounts)


def correct_merges(accounts, expected_pairs):
    return sum(1 for x, y in expected_pairs if same_account(accounts, x, y))


# ------------------------------------------------------------------- basics

def test_same_gstin_merges():
    gstin = make_gstin("29", "ABCDE1234F")
    a = rec("o1", type="order", name="Acme Robotics", gstin=gstin)
    b = rec("g1", type="gst", name="Acme Robotics Pvt Ltd", gstin=gstin)
    accounts = resolve([a, b], {})
    assert same_account(accounts, "o1", "g1")
    assert len(accounts) == 1


def test_exact_name_and_same_pin_merges():
    a = rec("o1", type="order", name="Acme Robotics", pin="560058")
    b = rec("e1", type="enquiry", name="ACME ROBOTICS", pin="560058")
    accounts = resolve([a, b], {})
    assert same_account(accounts, "o1", "e1")


def test_exact_name_alone_does_not_merge():
    # exact name = 1.5 pts -> probability passes but points < 2, so no merge
    a = rec("o1", type="order", name="Acme Robotics")
    b = rec("e1", type="enquiry", name="Acme Robotics")
    accounts = resolve([a, b], {})
    assert not same_account(accounts, "o1", "e1")
    _, points, _, _ = evidence(a, b)
    assert points == 1.5


def test_different_gstins_same_pan_merge():
    # Branch in another state: different GSTINs, same PAN.
    pan = "ABCDE1234F"
    a = rec("g1", type="gst", name="Acme Robotics", gstin=make_gstin("29", pan))
    b = rec("g2", type="gst", name="Acme Robotics", gstin=make_gstin("27", pan))
    accounts = resolve([a, b], {})
    assert same_account(accounts, "g1", "g2")


def test_sister_companies_never_merge():
    """Two owners, different PANs, shared phone, near-identical names."""
    a = rec(
        "s1", type="gst", name="Apex Systems", gstin=make_gstin("29", "AAAPL1234A"),
        phone="+91 98450 11111",
    )
    b = rec(
        "s2", type="gst", name="Apex System", gstin=make_gstin("29", "BBBPB5678B"),
        phone="+91 98450 11111",
    )
    score, points, reasons, blocked = evidence(a, b)
    assert blocked is True
    assert any("different PAN" in r for r in reasons)

    accounts = resolve([a, b], {})
    assert not same_account(accounts, "s1", "s2")

    # even a human "same" label cannot override a PAN clash in resolve()
    accounts = resolve([a, b], {("s1", "s2"): "same"})
    assert not same_account(accounts, "s1", "s2")


def test_cluster_cannot_link():
    """A~C and B~C by phone/name, but A and B have clashing PANs."""
    gstin_a = make_gstin("29", "AAAPA1111A")
    gstin_b = make_gstin("29", "BBBPA2222B")
    a = rec("A", type="gst", name="Alpha Robotics", gstin=gstin_a, phone="9000011111")
    b = rec("B", type="gst", name="Beta Robotics", gstin=gstin_b, phone="9000022222")
    # bridge record C: no PAN of its own, linked to both by phone+name tricks
    c = rec("C", type="enquiry", name="Alpha Robotics", phone="9000011111")
    d = rec("D", type="enquiry", name="Beta Robotics", phone="9000022222")

    # A~C merge (exact name 1.5 + phone 6... points 2.5), B~D merge similarly
    accounts = resolve([a, b, c, d], {})
    assert same_account(accounts, "A", "C")
    assert same_account(accounts, "B", "D")
    assert not same_account(accounts, "A", "B")

    # bridge via C sharing a phone with B too: still cannot-link via PANs
    c2 = rec("C2", type="enquiry", name="Alpha Robotics", phone="9000022222")
    accounts = resolve([a, b, c, c2, d], {})
    assert not same_account(accounts, "A", "B")


def test_signals_attach_never_merge():
    gstin = make_gstin("29", "ABCDE1234F")
    core_a = rec("g1", type="gst", name="Acme Robotics", gstin=gstin)
    core_b = rec("g2", type="gst", name="Beta Systems", gstin=make_gstin("29", "PQRST6789K"))
    tender = rec("t1", type="tender", name="Acme Robotics", gstin=gstin)
    job = rec("j1", type="job", name="Acme Robotics", gstin=gstin)
    anon = rec("s1", type="session", name="Acme Robotics", gstin=gstin, logged_in=False)

    accounts = resolve([core_a, core_b, tender, job, anon], {})
    acc_a = account_with(accounts, "g1")
    assert acc_a is not None
    signal_ids = {r["record_id"] for r in acc_a["signals"]}
    assert {"t1", "j1", "s1"} <= signal_ids
    # signals are not core records of any account
    for acc in accounts:
        for sid in ("t1", "j1", "s1"):
            assert sid not in acc["record_ids"]
    # accounts themselves never merged together
    assert not same_account(accounts, "g1", "g2")


def test_labels_force_and_block():
    gstin = make_gstin("29", "ABCDE1234F")
    a = rec("g1", type="gst", name="Acme Robotics", gstin=gstin)
    b = rec("o1", type="order", name="Unrelated Name", pin="110001")

    # weak pair + human "same" -> merged
    accounts = resolve([a, b], {("g1", "o1"): "same"})
    assert same_account(accounts, "g1", "o1")

    # strong pair + human "different" -> blocked
    c = rec("o2", type="order", name="Acme Robotics", gstin=gstin)
    accounts = resolve([a, c], {("g1", "o2"): "different"})
    assert not same_account(accounts, "g1", "o2")

    # review_label returns an updated copy
    labels = review_label({}, "g1", "o2", "different")
    assert labels == {("g1", "o2"): "different"}
    labels2 = review_label(labels, "o2", "g1", "same")
    assert labels2 == {("g1", "o2"): "same"}  # key normalised, old entry gone


# -------------------------------------------------------------- flag effects

def pan_fixture():
    pan = "ABCDE1234F"
    return [
        rec("g1", type="gst", name="Acme Robotics", gstin=make_gstin("29", pan)),
        rec("g2", type="gst", name="Acme Robotics", gstin=make_gstin("27", pan)),
        rec("u1", type="udyam", name="Beta Systems", pan="PQRST6789K"),
        rec("g3", type="gst", name="Beta Systems", gstin=make_gstin("29", "PQRST6789K")),
    ]


def test_flags_lower_match_rate():
    expected = [("g1", "g2"), ("u1", "g3")]

    on = resolve(pan_fixture(), {}, use_pan_linking=True)
    off = resolve(pan_fixture(), {}, use_pan_linking=False)
    assert correct_merges(on, expected) == 2
    assert correct_merges(off, expected) < correct_merges(on, expected)

    # normalisation: "Shree Acme Pvt Ltd" vs "Sri Acme" only match normalised
    norm_records = [
        rec("n1", type="order", name="M/s Shree Acme Robotics Pvt. Ltd.", pin="560058"),
        rec("n2", type="gst", name="Sri Acme Robotics Private Limited", pin="560058"),
    ]
    norm_pairs = [("n1", "n2")]
    on = resolve(norm_records, {}, use_normalisation=True)
    off = resolve(norm_records, {}, use_normalisation=False)
    assert correct_merges(on, norm_pairs) == 1
    assert correct_merges(off, norm_pairs) < correct_merges(on, norm_pairs)


# ------------------------------------------------------------------- review

def test_review_queue_and_label():
    gstin = make_gstin("29", "ABCDE1234F")
    a = rec("g1", type="gst", name="Acme Robotics", gstin=gstin)
    b = rec("o1", type="order", name="Acme Robotics")  # exact name only: 1.5 pts
    queue = review_queue([a, b], {})
    assert len(queue) == 1
    item = queue[0]
    assert item["a"]["record_id"] == "g1"
    assert item["b"]["record_id"] == "o1"
    assert item["a"]["type"] == "gst"
    assert "Acme Robotics" in item["a"]["summary"]
    assert 0.50 <= item["probability"] < 0.90 or item["points"] < 2
    ev = item["evidence"]
    assert ev["strong"] and ev["weak"] is not None and ev["against"] is not None

    # once labelled, the pair leaves the queue
    assert review_queue([a, b], {("g1", "o1"): "same"}) == []
    assert review_queue([], {}) == []


# ------------------------------------------------------------------ scaling

def _generated_records(n=500):
    rng = random.Random(42)
    companies = []
    for c in range(125):
        pan = "".join(rng.choices(string.ascii_uppercase, k=5)) + "".join(
            rng.choices(string.digits, k=4)
        ) + rng.choice(string.ascii_uppercase)
        name = f"Company {c} Robotics"
        pin = rng.choice(["560058", "411001", "600001", "500001", "400001", "110001"])
        phone = f"98{rng.randint(10000000, 99999999)}"
        email = f"contact{c}@company{c}.com"
        gstin = make_gstin(rng.choice(["29", "27", "33", "36"]), pan)
        companies.append((name, pin, phone, email, gstin))
    records = []
    for i in range(n):
        name, pin, phone, email, gstin = companies[i % len(companies)]
        rtype = ["order", "enquiry", "gst", "udyam"][i % 4]
        r = rec(f"r{i:04d}", type=rtype, name=name, pin=pin, phone=phone, email=email)
        if rtype in ("gst", "order"):
            r["gstin"] = gstin
        if rtype == "udyam":
            from resolver import _pan  # noqa: F401 (sanity import only)
            r["pan"] = gstin[2:12]
        records.append(r)
    return records


def test_resolves_500_under_3_seconds():
    records = _generated_records(500)
    start = time.perf_counter()
    accounts = resolve(records, {})
    elapsed = time.perf_counter() - start
    assert elapsed < 3.0, f"resolve took {elapsed:.2f}s"
    assert len(accounts) <= 125
    # determinism: same input -> same output shape
    again = resolve(records, {})
    assert [a["record_ids"] for a in accounts] == [a["record_ids"] for a in again]


def test_empty_input():
    assert resolve([], {}) == []
    assert resolve([], None) == []
    assert review_queue([], {}) == []


def test_evidence_probability_formula():
    import math

    score, points, reasons, blocked = evidence(
        rec("x", type="order", name="Acme"), rec("y", type="order", name="Acme")
    )
    prob = 1.0 / (1.0 + math.exp(-(score - 6)))
    assert 0.0 < prob < 1.0
    assert points == 1.5 and blocked is False
