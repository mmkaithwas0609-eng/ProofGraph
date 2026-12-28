"""M4 - clean one value at a time. Each function returns "" when the value is unusable."""
from __future__ import annotations

import datetime as dt
import re

from common import gst_check, pan_of

FREE_MAIL = ("gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "hotmail.com", "outlook.com", "rediffmail.com")


def text(value) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


def phone(value) -> str:
    """Indian mobile or landline -> 10 digits. '+91 98450 12345', '098450-12345' -> '9845012345'."""
    digits = re.sub(r"\D", "", text(value))
    if digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    if digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    return digits if len(digits) == 10 else ""


def gstin(value) -> str:
    """Upper-case GSTIN with a valid checksum, else ""."""
    g = re.sub(r"[^0-9A-Za-z]", "", text(value)).upper()
    return g if gst_check(g) else ""


def pan(value, gstin_value: str = "") -> str:
    p = re.sub(r"[^0-9A-Za-z]", "", text(value)).upper()
    if re.fullmatch(r"[A-Z]{5}\d{4}[A-Z]", p):
        return p
    if gstin_value:
        return pan_of(gstin_value) or ""
    return ""


def email(value) -> str:
    e = text(value).lower()
    return e if re.fullmatch(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", e) else ""


def domain(email_value: str) -> str:
    return email_value.split("@", 1)[1] if "@" in email_value else ""


def pin(value) -> str:
    m = re.search(r"\b(\d{3})\s?(\d{3})\b", text(value))
    return m.group(1) + m.group(2) if m else ""


DATE_FORMATS = ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d.%m.%Y", "%Y%m%d", "%d-%b-%Y", "%d %b %Y",
                "%d-%b-%y", "%Y-%m-%d %H:%M:%S", "%d-%m-%Y %H:%M:%S", "%d/%m/%Y %H:%M")


def date(value) -> str:
    """Any common Indian date -> YYYY-MM-DD. Day comes before month (31/12/2026)."""
    if isinstance(value, dt.datetime):
        return value.date().isoformat()
    if isinstance(value, dt.date):
        return value.isoformat()
    raw = text(value)
    for fmt in DATE_FORMATS:
        try:
            return dt.datetime.strptime(raw, fmt).date().isoformat()
        except ValueError:
            continue
    return ""
