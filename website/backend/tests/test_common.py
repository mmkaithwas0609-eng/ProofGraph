"""Tests for backend/common.py."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from common import gst_check, normalise_name, pan_of, pin_district


def _valid_gstin():
    """Build a 15-char GSTIN by computing its mod-36 check digit."""
    base = "24ABCDE1234F1Z"  # first 14 characters
    total = 0
    for i, c in enumerate(base):
        code = int(c) if c.isdigit() else ord(c) - ord("A") + 10
        product = code * (1 if i % 2 == 0 else 2)
        total += product // 36 + product % 36
    check = (36 - total % 36) % 36
    digit = str(check) if check < 10 else chr(ord("A") + check - 10)
    return base + digit


def test_normalise_name():
    assert (
        normalise_name("M/s Shree Acme Robotics Pvt. Ltd.")
        == normalise_name("Sri Acme Robotics Private Limited")
        == "sri acme robotics"
    )
    assert normalise_name("Shri Acme & Sons LLP") == "sri acme and sons"
    assert normalise_name("  Acme   Enterprises ") == "acme"
    assert normalise_name(None) == ""
    assert normalise_name("") == ""
    assert normalise_name("123 !!!") == "123"


def test_pan_of():
    gstin = _valid_gstin()
    assert gst_check(gstin) is True  # sanity: fixture is a real valid GSTIN
    assert pan_of(gstin) == "ABCDE1234F"  # characters 3-12, 1-indexed
    assert pan_of("") is None
    assert pan_of(None) is None
    assert pan_of("24ABCDE1234F1Z") is None  # 14 chars
    assert pan_of("24ABCDE1234F1Z55") is None  # 16 chars


def test_pin_district():
    # Exact match
    assert pin_district("560058") == {
        "district": "Bengaluru Urban",
        "state": "Karnataka",
    }
    # One digit off (380002 vs known 380001: only the last digit differs)
    assert pin_district("380002", allow_typo=True) == {
        "district": "Ahmedabad",
        "state": "Gujarat",
    }
    # Same one-digit typo, allow_typo=False
    assert pin_district("380002", allow_typo=False) is None
    # Two digits off (380099 vs 380001 differs in two places, away from all)
    assert pin_district("380099", allow_typo=True) is None
    # Unknown PIN
    assert pin_district("999999", allow_typo=True) is None
    # Invalid input
    assert pin_district("") is None
    assert pin_district("56005") is None
    assert pin_district(None) is None


def test_gst_check():
    valid = _valid_gstin()
    assert gst_check(valid) is True

    # One character changed (check digit) -> invalid
    changed = valid[:14] + ("0" if valid[14] != "0" else "1")
    assert gst_check(changed) is False

    # Wrong length / empty / None
    assert gst_check(valid[:14]) is False
    assert gst_check("ABC") is False
    assert gst_check("") is False
    assert gst_check(None) is False
