"""M1 - sample Tally, IndiaMART and Excel exports from the synthetic records.

The column layouts are our assumption of typical exports, not official formats.
Run from backend/:  python -m eval.make_samples
"""
import csv
from pathlib import Path

from openpyxl import Workbook

from generator import _full_gstin

BACKEND = Path(__file__).resolve().parents[1]
OUT = Path(__file__).resolve().parent / "samples"


def _order(company, gstin="", mobile="", email="", pin="", item="", date="2026-12-10"):
    return {"Company": company, "GSTIN": gstin, "Mobile": mobile, "Email": email, "PIN": pin, "Item": item, "Order Date": date}


# For the Live Upload page with DATASET=demo600. Two rows match quietly, two are new, two raise an alert.
LIVE_DEMO = [
    _order("M/s TRIDENTRA AUTOMATION PVT LTD", _full_gstin("29", "AAHCT2093K"), "+91 98800 33441", "", "560058", "HMI"),
    _order("Shaktivel Robotics Pvt. Ltd.", _full_gstin("27", "AAMCS7710H"), "098900-44552", "", "411 001", "LiDAR"),
    _order("Palmyra Dronetech LLP", "", "9791100227", "buy@palmyradrone.in", "600058", "frame"),
    _order("Palmyra Drone Tech LLP", "", "97911 00227", "buy@palmyradrone.in", "600058", "ESC"),
    # A sister firm answering Kaverina Engineering's phone, with its own mail domain and no GSTIN.
    _order("Kaverina Engineering Exports LLP", "", "9900055663", "sales@kaverinaexports.in", "560073", "stepper motor"),
    # A reseller typed one company's name and phone next to another company's GSTIN and mail.
    _order("Nilgiri Conveyors Pvt Ltd", _full_gstin("27", "AAMCS7710H"), "9442066774", "accounts@shaktivel.in", "411001", "PLC"),
]


def _write(path: Path, rows: list[dict]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def main(limit: int = 100) -> None:
    with (BACKEND / "data" / "records.csv").open(newline="", encoding="utf-8") as f:
        records = list(csv.DictReader(f))
    of = lambda kind: [r for r in records if r["record_type"] == kind][:limit]
    OUT.mkdir(exist_ok=True)
    _write(OUT / "tally_sales_register.csv", [{
        "Date": r["interaction_date"], "Voucher No": r["record_id"], "Party Name": r["company_name"],
        "GSTIN/UIN": r["gstin"], "Item Name": r["product"], "Pincode": r["pin"], "State": r["state"],
    } for r in of("order")])
    _write(OUT / "indiamart_leads.csv", [{
        "Query ID": r["record_id"], "Query Date": r["interaction_date"], "Company": r["company_name"],
        "Email": r["email"], "Mobile": r["phone"], "Product": r["product"], "City": r["district"],
        "Pincode": r["pin"],
    } for r in of("enquiry")])
    book = Workbook()
    sheet = book.active
    sheet.title = "Customers"
    sheet.append(["Customer Name", "GSTIN", "PAN", "Phone", "Email", "PIN", "District", "State"])
    for r in of("gst"):
        sheet.append([r[k] for k in ("company_name", "gstin", "pan", "phone", "email", "pin", "district", "state")])
    book.save(OUT / "customers.xlsx")
    _write(OUT / "live_demo_orders.csv", LIVE_DEMO)
    print("Wrote samples to", OUT)


if __name__ == "__main__":
    main()
