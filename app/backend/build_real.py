"""Build data/records_real.csv: real public records in ProofGraph's own record format.

    python build_real.py "path/to/udyam_download.csv"

Input 1  the "List of MSME Registered Units under UDYAM" file from data.gov.in (any size)
Input 2  data/real/gem_drone_bids.csv, drone bids read from bidplus.gem.gov.in

Only registered companies (Ltd / LLP) are kept, never sole owners, and addresses are dropped.
Nothing is invented: these sources hold no GSTIN, PAN, phone, email or orders, so those stay empty.
"""
from __future__ import annotations

import csv
import datetime as dt
import html
import json
import re
import sys
from pathlib import Path

from common import normalise_name
from generator import RECORD_FIELDS

DATA = Path(__file__).resolve().parent / "data"
BIDS = DATA / "real" / "gem_drone_bids.csv"
OUT = DATA / "records_real.csv"
PINS = DATA / "real" / "pins.json"
REGISTER_SEEN = "2026-12-27"   # "Updated On" shown by data.gov.in for the downloaded file

COMPANY = re.compile(r"\b(PRIVATE LIMITED|PVT\.? ?LTD|LIMITED|LTD|LLP)\b", re.I)
DRONE_NAME = re.compile(r"\b(drones?|uav|uas|unmanned|aerial|avionics?|aero\w*|robot\w*)", re.I)
# Industry (NIC) codes a drone-parts seller cares about, in plain words. Most relevant first.
ACTIVITY = {
    "3030": "Aircraft, drones and their parts", "2651": "Measuring, testing and navigation instruments",
    "2610": "Electronic components and boards", "2710": "Motors, generators and power control", "2720": "Batteries",
}


def tidy(name: str) -> str:
    name = re.sub(r"\s+", " ", html.unescape(html.unescape(name))).strip(" ,.")
    return re.sub(r"^m\s*/\s*s[.\s]*", "", name, flags=re.I).strip()


def activity(raw: str) -> str:
    """The most relevant registered activity, as 'plain words (NIC 30305)'."""
    codes = re.findall(r'"NIC5DigitId"\s*:\s*"(\d{5})"', raw)
    for prefix, words in ACTIVITY.items():
        for code in codes:
            if code.startswith(prefix):
                return f"{words} (NIC {code})"
    found = re.search(r'"NIC5DigitId"\s*:\s*"(\d{5})"\s*,\s*"Description"\s*:\s*"([^"]*)', raw)
    if not found:
        return ""
    words = re.split(r"[;(]", html.unescape(found[2]))[0].strip()
    return f"{words[:90].strip()} (NIC {found[1]})"


def blank(**known) -> dict:
    return {**{f: "" for f in RECORD_FIELDS}, **known}


def udyam_rows(path: Path) -> list[dict]:
    csv.field_size_limit(10_000_000)
    companies, wanted = [], set()
    with path.open(encoding="utf-8-sig", errors="replace", newline="") as f:
        for row in csv.DictReader(f):
            if not COMPANY.search(row["EnterpriseName"]):
                continue
            name = tidy(row["EnterpriseName"])
            companies.append((name, row))
            relevant = any(c.startswith(tuple(ACTIVITY)) for c in re.findall(r"(?<!\d)\d{5}(?!\d)", row["Activities"]))
            if relevant or DRONE_NAME.search(name):
                wanted.add(normalise_name(name))
    out, seen = [], set()
    for name, row in companies:   # every registration of a wanted company, so the matcher has work to do
        clean = normalise_name(name)
        if not clean or clean not in wanted:
            continue
        pin = re.sub(r"\.0$", "", row["Pincode"].strip())
        try:
            since = dt.datetime.strptime(row["RegistrationDate"].strip(), "%d/%m/%Y").strftime("%d %b %Y")
        except ValueError:
            since = ""
        key = (name.upper(), pin, since, row["Activities"])
        if key in seen:
            continue
        seen.add(key)
        what = activity(row["Activities"])
        out.append(blank(
            record_type="udyam", company_name=name, pin=pin if re.fullmatch(r"[1-9]\d{5}", pin) else "",
            district="Bengaluru Urban" if row["District"].strip().upper() == "BENGALURU (URBAN)" else row["District"].title(),
            state=row["State"].strip().title(), interaction_date=REGISTER_SEEN,
            product=what + (f", registered {since}" if since else ""),
        ))
    out.sort(key=lambda r: (r["company_name"].upper(), r["pin"], r["product"]))
    for n, r in enumerate(out, start=1):
        r["record_id"], r["source_id"] = f"UDY{n:05d}", f"udyam:{n}"
    return out


def gem_rows(path: Path = BIDS) -> list[dict]:
    """One tender record per bid, and one 'buyer' record per department exactly as GeM names it."""
    with path.open(encoding="utf-8-sig", newline="") as f:
        bids = list(csv.DictReader(f))
    latest: dict[str, str] = {}
    out = []
    for n, bid in enumerate(bids, start=1):
        buyer = bid["buyer"]
        latest[buyer] = max(latest.get(buyer, ""), bid["start_date"])
        closes = dt.date.fromisoformat(bid["end_date"]).strftime("%d %b %Y")
        out.append(blank(record_id=f"GEM{n:05d}", record_type="tender", company_name=buyer,
                         interaction_date=bid["start_date"], source_id=bid["bid_number"],
                         product=f"{bid['item_as_listed']} (quantity {bid['quantity']}, closes {closes}, bid {bid['bid_number']})"))
    for n, (buyer, seen) in enumerate(sorted(latest.items()), start=1):
        out.append(blank(record_id=f"BUY{n:05d}", record_type="buyer", company_name=buyer,
                         interaction_date=seen, source_id=f"gem-buyer:{n}"))
    return out


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    companies, bids = udyam_rows(Path(sys.argv[1])), gem_rows()
    if not companies:
        sys.exit("No matching companies found. Is this the Udyam file with the EnterpriseName column?")
    with OUT.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=RECORD_FIELDS)
        w.writeheader()
        w.writerows(companies + bids)
    # Every 560xxx PIN is Bengaluru. Kept so a real PIN is not mistaken for a typing error.
    pins = sorted({r["pin"] for r in companies if r["pin"].startswith("560")})
    PINS.write_text(json.dumps({p: {"district": "Bengaluru Urban", "state": "Karnataka"} for p in pins}, indent=0), encoding="utf-8")
    print(f"{len(companies)} Udyam registrations and {len(bids)} GeM rows written to {OUT}")


if __name__ == "__main__":
    main()
