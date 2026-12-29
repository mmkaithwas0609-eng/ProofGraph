"""
ProofGraph - M1 synthetic dataset generator
Usage:
    python generator.py --seed 7
    python generator.py --seed 7 --companies 60 --noise 0.25
    python generator.py --seed 10 --records 3000 --noise 0.35

Outputs:
    data/records.csv  - messy source records (NO company_id column)
    data/truth.csv    - hidden ground-truth mapping: record_id -> company_id

This is a standalone M1 implementation. Before integration, compare gst_check()
with the version supplied by M2 in common.py.
"""

from __future__ import annotations

import argparse
import csv
import os
import random
import re
import string
from datetime import date, timedelta
from pathlib import Path
from typing import Any


RECORD_FIELDS = [
    "record_id", "record_type", "company_name", "gstin", "pan",
    "phone", "email", "email_domain", "pin", "district", "state",
    "ip_address", "product", "interaction_date", "source_id",
]

TRUTH_FIELDS = ["record_id", "company_id"]

# 20 cities, each with real PIN codes that belong to it, so a record's
# district always matches its PIN (unless noise adds a PIN typo).
CITIES = [
    # (state code, state, city, district, PINs)
    ("29", "Karnataka", "Bengaluru", "Bengaluru Urban", ["560058", "560073", "560100"]),
    ("29", "Karnataka", "Mysuru", "Mysuru", ["570001", "570016"]),
    ("29", "Karnataka", "Mangaluru", "Dakshina Kannada", ["575001"]),
    ("29", "Karnataka", "Belagavi", "Belagavi", ["590001"]),
    ("29", "Karnataka", "Hubballi", "Dharwad", ["580020"]),
    ("27", "Maharashtra", "Pune", "Pune", ["411001", "411026", "411057"]),
    ("27", "Maharashtra", "Mumbai", "Mumbai", ["400001", "400093"]),
    ("27", "Maharashtra", "Nagpur", "Nagpur", ["440001"]),
    ("27", "Maharashtra", "Nashik", "Nashik", ["422001"]),
    ("07", "Delhi", "Delhi", "New Delhi", ["110001", "110020"]),
    ("33", "Tamil Nadu", "Chennai", "Chennai", ["600001", "600032", "600058"]),
    ("33", "Tamil Nadu", "Coimbatore", "Coimbatore", ["641001", "641021"]),
    ("33", "Tamil Nadu", "Madurai", "Madurai", ["625001"]),
    ("36", "Telangana", "Hyderabad", "Hyderabad", ["500001", "500032", "500081"]),
    ("09", "Uttar Pradesh", "Noida", "Gautam Buddha Nagar", ["201301"]),
    ("09", "Uttar Pradesh", "Lucknow", "Lucknow", ["226001"]),
    ("24", "Gujarat", "Ahmedabad", "Ahmedabad", ["380001", "380015"]),
    ("19", "West Bengal", "Kolkata", "Kolkata", ["700001", "700091"]),
    ("32", "Kerala", "Kochi", "Ernakulam", ["682001", "682030"]),
    ("08", "Rajasthan", "Jaipur", "Jaipur", ["302001"]),
]

# Same information grouped by state, kept for older code and tests:
# (state code, state, [districts]).
INDIAN_STATES = [
    (code, state, [c[3] for c in CITIES if c[1] == state])
    for code, state in dict.fromkeys((c[0], c[1]) for c in CITIES)
]

PREFIXES = ["Aster", "Apex", "Bharat", "Cobalt", "Delta", "Eagle", "Falcon",
            "Garuda", "Helios", "Indus", "Jupiter", "Krypton", "Nova",
            "Orion", "Quantum", "Shree", "Vertex", "Zenith",
            "Aadhya", "Agni", "Akash", "Anant", "Arjun", "Ashoka", "Chetak", "Deccan",
            "Dhruva", "Ekam", "Gagan", "Ganga", "Hiranya", "Ira", "Jyoti", "Kaveri",
            "Kalpa", "Kinetic", "Lakshya", "Mahindra", "Meru", "Mitra", "Navya", "Nilgiri",
            "Om Sai", "Param", "Prithvi", "Pragati", "Ravi", "Rudra", "Sahyadri", "Sankalp",
            "Saarthi", "Shakti", "Sudarshan", "Surya", "Swastik", "Tarang", "Tejas", "Trident",
            "Utkarsh", "Varun", "Vayu", "Vega", "Vistar", "Vyom", "Yantra", "Shree Lakshmi",
            "Shree Ganesh", "Sri Balaji", "Amrit", "Bhavya", "Charak", "Dakshin", "Eklavya",
            "Indra", "Kailash", "Kirti", "Madhav", "Nakshatra", "Narmada", "Pavan", "Pushpak",
            "Sagar", "Satpura", "Shivalik", "Sindhu", "Tapti", "Udaan", "Vindhya", "Yamuna",
            "Zeal", "Arya", "Brahma", "Chakra", "Disha", "Garima", "Kesari", "Matrix"]
INDUSTRIES = ["Robotics", "Automation", "Aerospace", "Electronics",
              "Manufacturing", "Engineering", "UAV Systems"]
BUILDS = {
    "drone": ["flight controller", "LiPo battery", "frame", "motors", "ESC", "GPS module"],
    "AMR": ["motor driver", "wheel encoder", "LiDAR", "battery pack", "controller"],
    "3D-print farm": ["stepper motor", "hotend", "extruder", "print bed", "controller board"],
    "factory automation": ["PLC", "proximity sensor", "servo motor", "HMI", "conveyor belt"],
}
FIRST_NAMES = ["Aarav", "Vivaan", "Aditya", "Arjun", "Rahul", "Ananya", "Diya",
               "Ishita", "Kavya", "Meera", "Rohan", "Sanjay", "Neha", "Priya"]
LAST_NAMES = ["Sharma", "Rao", "Patel", "Reddy", "Iyer", "Nair", "Gupta",
              "Kulkarni", "Singh", "Menon", "Joshi", "Kumar"]
PRODUCTS = sorted({p for values in BUILDS.values() for p in values})
BASE_DATE = date(2026, 12, 10)


def gstin_checksum(first_14: str) -> str:
    """Return the GSTIN check character for the first 14 characters."""
    chars = string.digits + string.ascii_uppercase
    factor, total = 2, 0
    for char in reversed(first_14):
        code = chars.index(char)
        product = factor * code
        total += (product // 36) + (product % 36)
        factor = 1 if factor == 2 else 2
    check_code = (36 - (total % 36)) % 36
    return chars[check_code]


def gst_check(gstin: str) -> bool:
    """Basic GSTIN structure + checksum validation; reconcile with M2's function."""
    if not isinstance(gstin, str) or not re.fullmatch(r"\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]", gstin):
        return False
    return gstin[-1] == gstin_checksum(gstin[:14])


def make_pan(rng: random.Random) -> str:
    # PAN structure: 5 letters, 4 digits, 1 letter. Fourth character P = individual;
    # company PANs commonly use C as the fourth character.
    return (
        rng.choice(string.ascii_uppercase)
        + rng.choice(string.ascii_uppercase)
        + rng.choice(string.ascii_uppercase)
        + "C"
        + rng.choice(string.ascii_uppercase)
        + "".join(rng.choice(string.digits) for _ in range(4))
        + rng.choice(string.ascii_uppercase)
    )


def make_gstin(state_code: str, pan: str, entity_no: int, rng: random.Random) -> str:
    first_14 = f"{state_code}{pan}{entity_no % 10}Z"
    return first_14 + gstin_checksum(first_14)


def make_phone(rng: random.Random) -> str:
    return str(rng.choice("6789")) + "".join(rng.choice(string.digits) for _ in range(9))


def normalise_domain(domain: str) -> str:
    return domain.lower().strip()


def noisy_name(name: str, rng: random.Random, noise: float) -> str:
    if rng.random() >= noise:
        return name
    variants = [
        lambda s: s.replace("Private Limited", "Pvt Ltd"),
        lambda s: s.replace("Private Limited", "P Ltd"),
        lambda s: s.replace("Shree", "Shri").replace("shree", "shri"),
        lambda s: s.replace("Shree", "Sri").replace("shree", "sri"),
        lambda s: "M/s " + s,
        lambda s: s.upper(),
        lambda s: s.replace(" & ", " and "),
    ]
    result = rng.choice(variants)(name)
    if result == name:
        words = name.split()
        candidates = [i for i, word in enumerate(words) if len(word) > 4]
        if candidates:
            i = rng.choice(candidates)
            word = words[i]
            j = rng.randrange(len(word))
            words[i] = word[:j] + word[j + 1:]
            result = " ".join(words)
    return result


def maybe_typo_pin(pin: str, rng: random.Random, noise: float) -> str:
    if rng.random() >= noise:
        return pin
    i = rng.randrange(6)
    replacement = rng.choice([d for d in string.digits if d != pin[i]])
    return pin[:i] + replacement + pin[i + 1:]


def make_company(company_id: str, rng: random.Random, lead: bool = False,
                 used_names: set[tuple[str, str]] | None = None) -> dict[str, Any]:
    state_code, state, _city, district, city_pins = rng.choice(CITIES)
    prefix = rng.choice(PREFIXES)
    industry = rng.choice(INDUSTRIES)
    # Keep company names unique while unused combinations remain (real markets do
    # have clashes; the sister-company pairs below create those on purpose).
    if used_names is not None:
        tries = 0
        while (prefix, industry) in used_names and tries < 50:
            prefix, industry = rng.choice(PREFIXES), rng.choice(INDUSTRIES)
            tries += 1
        used_names.add((prefix, industry))
    suffix = rng.choice(["Private Limited", "Pvt Ltd", "Limited", "LLP"])
    legal_name = f"{prefix} {industry} {suffix}"
    pan = make_pan(rng)
    phone = make_phone(rng)
    # Most companies use a distinct documentation-range IP; some share an
    # office/NAT IP to create realistic cross-company ambiguity.
    if rng.random() < 0.25:
        ip_address = rng.choice(SHARED_IPS)
    else:
        company_number = int(re.sub(r"\D", "", company_id) or "1")
        if company_id.startswith("L"):
            company_number += 4000
        # One distinct address per company, even for thousands of companies.
        ip_address = f"10.{20 + (company_number - 1) // 64516}.{((company_number - 1) // 254) % 254 + 1}.{(company_number - 1) % 254 + 1}"
    domain = f"{re.sub('[^a-z0-9]', '', prefix.lower())}{rng.randint(10, 999)}.in"
    pins = rng.sample(city_pins, k=min(len(city_pins), rng.randint(1, 3)))
    build = rng.choice(list(BUILDS))
    owned = rng.sample(BUILDS[build], k=rng.randint(1, min(4, len(BUILDS[build]))))
    primary_gstin = make_gstin(state_code, pan, 1, rng)
    gstins = [primary_gstin]
    gstin_locations = {
        primary_gstin: {
            "state_code": state_code,
            "state": state,
            "district": district,
            "pins": pins,
        }
    }
    if rng.random() < 0.25:
        other_state_code, other_state, _other_city, branch_district, other_pins = rng.choice(
            [x for x in CITIES if x[0] != state_code]
        )
        branch_gstin = make_gstin(other_state_code, pan, 2, rng)
        branch_pins = rng.sample(other_pins, k=min(len(other_pins), rng.randint(1, 3)))
        gstins.append(branch_gstin)
        gstin_locations[branch_gstin] = {
            "state_code": other_state_code,
            "state": other_state,
            "district": branch_district,
            "pins": branch_pins,
        }
    return {
        "company_id": company_id, "legal_name": legal_name, "pan": pan,
        "gstins": gstins, "gstin_locations": gstin_locations,
        "phone": phone, "ip_address": ip_address, "domain": domain, "pins": pins,
        "district": district, "state": state, "build": build, "owned": owned,
        "lead": lead,
    }


def make_record(record_id: str, company: dict[str, Any], record_type: str,
                rng: random.Random, noise: float, source_id: str | None = None) -> dict[str, Any]:
    # Non-GST source records use the primary registration. Dedicated GST
    # records below can represent the company's other-state branch GSTIN.
    gstin = company["gstins"][0]
    if record_type == "gst" and source_id and source_id.startswith("GST-"):
        requested_gstin = source_id[4:]
        if requested_gstin in company["gstin_locations"]:
            gstin = requested_gstin

    location = company["gstin_locations"].get(gstin, {
        "state": company["state"],
        "district": company["district"],
        "pins": company["pins"],
    }) if record_type == "gst" else {
        "state": company["state"],
        "district": company["district"],
        "pins": company["pins"],
    }
    pin = rng.choice(location["pins"])
    name = noisy_name(company["legal_name"], rng, noise)
    if record_type == "gst":
        # The GST registry holds the clean legal name; noise comes from the other sources.
        name = company["legal_name"]
    if rng.random() < noise * 0.35:
        gstin = ""
    if rng.random() < noise * 0.25:
        phone = ""
    else:
        phone = company["phone"]
    if record_type == "session":
        email = f"user{rng.randint(1, 9)}@{company['domain']}"
    elif record_type == "enquiry":
        first = rng.choice(FIRST_NAMES).lower()
        last = rng.choice(LAST_NAMES).lower()
        email = f"{first}.{last}{rng.randint(1, 999)}@gmail.com"
    else:
        email = f"accounts@{company['domain']}"
    if rng.random() < noise * 0.25:
        email = ""
    ip = company["ip_address"]
    days_ago = rng.randint(0, 365)
    return {
        "record_id": record_id,
        "record_type": record_type,
        "company_name": name,
        "gstin": gstin,
        "pan": company["pan"] if record_type in ("gst", "udyam") and rng.random() > noise else "",
        "phone": phone,
        "email": email,
        "email_domain": normalise_domain(email.split("@")[-1]) if email and "@" in email else "",
        "pin": maybe_typo_pin(pin, rng, noise),
        "district": location["district"],
        "state": location["state"],
        "ip_address": ip,
        "product": rng.choice(company["owned"] if company["owned"] else PRODUCTS),
        "interaction_date": (BASE_DATE - timedelta(days=days_ago)).isoformat(),
        "source_id": source_id or f"SRC-{record_id}",
    }


SHARED_IPS = [f"103.20.30.{i}" for i in range(10, 16)]


RECORDS_PER_COMPANY = 7.6  # average records per customer company, leads included


# DATASET=full (default) is the shipped 3,000-record set; DATASET=demo is a small one for hosting.
DATASETS = {
    "full": {"seed": 10, "records": 3000, "noise": 0.35},
    "demo": {"seed": 10, "records": 300, "noise": 0.35},
    # The finale demo: 600 records with planted cases (see PLANTED_CASES) for the "How it works" pages.
    "demo600": {"seed": 10, "records": 600, "noise": 0.35, "companies": 82},
}


def dataset_config(name: str | None = None) -> dict[str, Any]:
    """Settings for the named dataset, or for $DATASET when no name is given."""
    name = (name or os.environ.get("DATASET") or "full").strip().lower()
    if name not in DATASETS:
        raise ValueError(f"DATASET must be one of {sorted(DATASETS)}, not {name!r}")
    return dict(DATASETS[name])


def companies_for(records: int) -> int:
    """Customer companies needed for about `records` records (a few spare, trimmed later)."""
    return max(10, int(records / RECORDS_PER_COMPANY) + 12)


def make_dataset(seed: int = 7, companies: int = 60, noise: float = 0.25,
                 output_dir: str | Path | None = None,
                 records_wanted: int | None = None) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    """Make a messy dataset and its answer key.

    records_wanted: if given, `companies` is worked out from it and the output is
    trimmed to exactly that many records (only public-record lead rows are dropped).
    """
    if records_wanted is not None:
        if records_wanted < 80:
            raise ValueError("records_wanted must be at least 80")
        companies = companies_for(records_wanted)
    if companies < 10:
        raise ValueError("companies must be at least 10")
    if not 0 <= noise <= 0.8:
        raise ValueError("noise must be between 0 and 0.8")

    rng = random.Random(seed)
    used_names: set[tuple[str, str]] = set()
    customer_companies = [
        make_company(f"C{i:03d}", rng, used_names=used_names) for i in range(1, companies + 1)
    ]

    # Create six pairs of sister companies. Each pair shares a phone number
    # and has similar legal names, but keeps separate company IDs, PANs and GSTINs.
    for i in range(0, min(12, len(customer_companies) - 1), 2):
        company_a = customer_companies[i]
        company_b = customer_companies[i + 1]

        base_name = company_a["legal_name"]
        for suffix in ("Private Limited", "Pvt Ltd", "Limited", "LLP"):
            if base_name.endswith(suffix):
                base_name = base_name[:-len(suffix)].strip()
                break

        company_a["legal_name"] = base_name + " Private Limited"
        company_b["legal_name"] = base_name + " LLP"
        company_b["phone"] = company_a["phone"]

    records: list[dict[str, Any]] = []
    truth: list[dict[str, str]] = []
    record_counter = 1

    def add(company: dict[str, Any], kind: str, source_id: str | None = None) -> None:
        nonlocal record_counter
        rid = f"R{record_counter:05d}"
        records.append(make_record(rid, company, kind, rng, noise, source_id))
        truth.append({"record_id": rid, "company_id": company["company_id"]})
        record_counter += 1

    # Customer companies: generate the source mix specified in the build plan.
    for company in customer_companies:
        for _ in range(rng.randint(1, 3)):
            add(company, "order")
        if rng.random() < 0.65:
            add(company, "enquiry")
        for _ in range(rng.randint(1, 2)):
            add(company, "session")
        for gstin in company["gstins"]:
            add(company, "gst", source_id=f"GST-{gstin}")
        if rng.random() < 0.55:
            add(company, "udyam")
        if rng.random() < 0.30:
            tender_id = f"TENDER-{company['company_id']}"
            add(company, "tender", source_id=tender_id)
            # Half of tenders are mirrored on CPPP; source_id allows origin deduplication.
            if rng.random() < 0.5:
                add(company, "tender", source_id=tender_id)
        if rng.random() < 0.30:
            add(company, "job_post")

    # Public-record-only lead companies: no orders or customer interactions.
    lead_count = max(1, round(companies * 0.4))
    for i in range(1, lead_count + 1):
        lead = make_company(f"L{i:03d}", rng, lead=True, used_names=used_names)
        add(lead, "gst")
        if rng.random() < 0.55:
            add(lead, "udyam")
        if rng.random() < 0.30:
            add(lead, "tender")

    if records_wanted is not None:
        if len(records) < records_wanted:
            raise ValueError(f"only {len(records)} records generated; raise RECORDS_PER_COMPANY margin")
        # Leads come last, so trimming drops only public-record rows of the last leads.
        records, truth = records[:records_wanted], truth[:records_wanted]

    if output_dir is not None:
        write_csvs(records, truth, output_dir)

    return records, truth


# ------------------------------------------------------------------ planted demo cases

def _planted(name: str, pan: str = "", phone: str = "", email: str = "", pin: str = "", place: tuple = ("", ""),
             gstin: str = "", kind: str = "order", product: str = "motors", days: int = 30, ip: str = "") -> dict[str, Any]:
    return {"record_type": kind, "company_name": name, "gstin": gstin, "pan": pan, "phone": phone, "email": email,
            "email_domain": email.split("@")[-1] if "@" in email else "", "pin": pin, "district": place[0],
            "state": place[1], "ip_address": ip, "product": product,
            "interaction_date": (BASE_DATE - timedelta(days=days)).isoformat()}


def _full_gstin(state_code: str, pan: str, entity: int = 1) -> str:
    first_14 = f"{state_code}{pan}{entity}Z"
    return first_14 + gstin_checksum(first_14)


PUNE, KOCHI, CHENNAI = ("Pune", "Maharashtra"), ("Ernakulam", "Kerala"), ("Chennai", "Tamil Nadu")
BENGALURU, HYDERABAD, MADURAI = ("Bengaluru Urban", "Karnataka"), ("Hyderabad", "Telangana"), ("Madurai", "Tamil Nadu")

# case name -> (does it create a false merge?, [(true company id, record)])
PLANTED_CASES: dict[str, tuple[bool, list[tuple[str, dict[str, Any]]]]] = {
    # Three sister companies answer one family phone. Two of them never gave a GSTIN, so no PAN can block the join.
    "sister_companies": (True, [
        ("P01", _planted("Meridian Robotics Private Limited", "", "9820011223", "accounts@meridianrobotics.in", "411026",
                         PUNE, _full_gstin("27", "AAKCM4471Q"), "gst", days=60)),
        ("P02", _planted("Meridian Robotics Exports LLP", "", "9820011223", "sales@meridianexports.in", "411026", PUNE,
                         product="LiDAR", days=35)),
        ("P03", _planted("Meridian Robotics Spares Pvt Ltd", "", "9820011223", "sales@meridianspares.in", "411026", PUNE,
                         product="battery pack", days=12)),
    ]),
    # A mobile number moved to a new firm in the same shared office, which also gives every tenant the same mail domain.
    "reassigned_mobile_1": (True, [
        ("P04", _planted("Coral Packaging Works", "", "9847055310", "coral@backwaterdesk.in", "682030", KOCHI,
                         product="conveyor belt", days=340)),
        ("P05", _planted("Hyderon Flight Labs", "", "9847055310", "hyderon@backwaterdesk.in", "682030", KOCHI,
                         product="flight controller", days=9)),
    ]),
    "reassigned_mobile_2": (True, [
        ("P06", _planted("Monsoon Fabrics", "", "9444071829", "monsoon@marinadesk.in", "600032", CHENNAI,
                         product="proximity sensor", days=310)),
        ("P07", _planted("Quadrix Avionics", "", "9444071829", "quadrix@marinadesk.in", "600032", CHENNAI,
                         product="GPS module", days=15)),
    ]),
    # One legal company registered in three states: one PAN, three GSTINs. This merge is correct.
    "three_states": (False, [
        ("P08", _planted("Tridentra Automation Private Limited", "", "9880033441", "accounts@tridentra.in", "560058",
                         BENGALURU, _full_gstin("29", "AAHCT2093K"), "gst", days=80)),
        ("P08", _planted("Tridentra Automation Private Limited", "", "", "accounts@tridentra.in", "411057", PUNE,
                         _full_gstin("27", "AAHCT2093K"), "gst", days=75)),
        ("P08", _planted("Tridentra Automation Private Limited", "", "", "", "500081", HYDERABAD,
                         _full_gstin("36", "AAHCT2093K"), "order", "PLC", 18)),
    ]),
    # The same company written in Hindi and in Kannada. The name cleaner reads neither, so the GSTIN joins them.
    "hindi_spelling": (False, [
        ("P09", _planted("Shaktivel Robotics Private Limited", "", "9890044552", "accounts@shaktivel.in", "411001", PUNE,
                         _full_gstin("27", "AAMCS7710H"), "gst", days=50)),
        ("P09", _planted("शक्तिवेल रोबोटिक्स", "", "9890044552", "", "411001", PUNE,
                         _full_gstin("27", "AAMCS7710H"), "order", "wheel encoder", 25)),
    ]),
    "kannada_spelling": (False, [
        ("P10", _planted("Kaverina Engineering LLP", "", "9900055663", "accounts@kaverina.in", "560073", BENGALURU,
                         _full_gstin("29", "AAJCK5528R"), "gst", days=44)),
        ("P10", _planted("ಕಾವೇರಿನ ಎಂಜಿನಿಯರಿಂಗ್", "", "9900055663", "", "560073", BENGALURU,
                         _full_gstin("29", "AAJCK5528R"), "order", "stepper motor", 20)),
    ]),
    # The worked example of the Scoring Lab: same phone (+6) and name similarity 0.97 (+5), nothing else. z = 5, p = 0.993.
    "name_typo": (False, [
        ("P11", _planted("Nilgiri Conveyors Pvt Ltd", phone="9442066774", product="conveyor belt", days=28)),
        ("P11", _planted("Nilgri Conveyors Pvt Ltd", phone="9442066774", email="nilgiri.conveyors@gmail.com",
                         place=("", ""), kind="enquiry", product="HMI", days=6)),
    ]),
}


def plant_cases(records: list[dict[str, Any]], truth: list[dict[str, str]], total: int) -> dict[str, list[str]]:
    """Trim the end (public-record lead rows only) and append the planted cases, giving `total` rows.
    Returns {case name: [record ids]}."""
    planted = [(case, company, row) for case, (_, rows) in PLANTED_CASES.items() for company, row in rows]
    keep = total - len(planted)
    if len(records) < keep or any(t["company_id"].startswith("C") for t in truth[keep:]):
        raise ValueError("the base dataset does not leave room for the planted cases")
    del records[keep:], truth[keep:]
    placed: dict[str, list[str]] = {}
    for number, (case, company, row) in enumerate(planted, start=keep + 1):
        rid = f"R{number:05d}"
        records.append({"record_id": rid, **row, "source_id": f"SRC-{rid}"})
        truth.append({"record_id": rid, "company_id": company})
        placed.setdefault(case, []).append(rid)
    return placed


def make_named_dataset(name: str) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    """A preset dataset, planted cases included."""
    preset = dataset_config(name)
    if "companies" in preset:
        records, truth = make_dataset(preset["seed"], preset["companies"], preset["noise"])
        plant_cases(records, truth, preset["records"])
        return records, truth
    return make_dataset(preset["seed"], noise=preset["noise"], records_wanted=preset["records"])


def write_csvs(records: list[dict[str, Any]], truth: list[dict[str, str]],
               output_dir: str | Path, suffix: str = "") -> None:
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    with (out / f"records{suffix}.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=RECORD_FIELDS)
        writer.writeheader()
        writer.writerows(records)
    with (out / f"truth{suffix}.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=TRUTH_FIELDS)
        writer.writeheader()
        writer.writerows(truth)


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate ProofGraph synthetic records")
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--companies", type=int, default=60)
    parser.add_argument("--noise", type=float, default=0.25)
    parser.add_argument("--records", type=int, default=None,
                        help="exact number of records (overrides --companies)")
    parser.add_argument("--output", default="data")
    parser.add_argument("--dataset", choices=sorted(DATASETS), help="preset; overrides seed, records and noise")
    args = parser.parse_args()

    if args.dataset:
        preset = dataset_config(args.dataset)
        args.seed, args.records, args.noise = preset["seed"], preset["records"], preset["noise"]
    if args.dataset == "demo600":
        records, truth = make_named_dataset("demo600")
        write_csvs(records, truth, args.output, "_demo600")
    else:
        records, truth = make_dataset(args.seed, args.companies, args.noise, args.output, args.records)
    valid_gstins = [r["gstin"] for r in records if r["gstin"]]
    invalid = [g for g in valid_gstins if not gst_check(g)]
    customers = len({t["company_id"] for t in truth if t["company_id"].startswith("C")})
    cities = len({r["district"] for r in records})
    print(f"Generated {len(records)} records for {customers} customer companies in {cities} cities.")
    print(f"Ground-truth mappings: {len(truth)}")
    print(f"Non-empty GSTINs: {len(valid_gstins)} | Invalid GSTINs: {len(invalid)}")
    print(f"Output directory: {Path(args.output).resolve()}")
    if invalid:
        raise SystemExit("GSTIN validation failed; do not hand this dataset to M2.")


if __name__ == "__main__":
    main()
