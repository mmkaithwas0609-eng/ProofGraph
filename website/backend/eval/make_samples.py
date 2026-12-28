"""M1 - sample Tally, IndiaMART and Excel exports from the synthetic records.

The column layouts are our assumption of typical exports, not official formats.
Run from backend/:  python -m eval.make_samples
"""
import csv
from pathlib import Path

from openpyxl import Workbook

BACKEND = Path(__file__).resolve().parents[1]
OUT = Path(__file__).resolve().parent / "samples"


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
    print("Wrote samples to", OUT)


if __name__ == "__main__":
    main()
