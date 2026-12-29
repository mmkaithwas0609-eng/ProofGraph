"""M4 (C2) - importing a seller's own CSV, Excel and Tally files."""
import io
import json

import pytest

from importers import normalise as n
from importers.mapping import apply_mapping, suggest_mapping

GOOD_GSTIN = "29AABCU9603R1ZJ"   # valid checksum


def test_normalise_values():
    assert n.phone("+91 98450-12345") == "9845012345"
    assert n.phone("098450 12345") == "9845012345"
    assert n.phone("12345") == ""
    assert n.gstin(" 29aabcu9603r1zj ") == GOOD_GSTIN
    assert n.gstin("29AABCU9603R1ZX") == ""             # wrong checksum
    assert n.pan("", GOOD_GSTIN) == "AABCU9603R"
    assert n.pin("Peenya, Bengaluru 560 058") == "560058"
    assert n.date("31/12/2026") == "2026-12-31"
    assert n.date("20261231") == "2026-12-31"
    assert n.email("Ravi@Example.IN") == "ravi@example.in"


def test_indiamart_headers_are_detected():
    headers = ["SENDER_NAME", "SENDER_COMPANY", "SENDER_MOBILE", "SENDER_EMAIL", "SENDER_PINCODE", "QUERY_PRODUCT_NAME", "QUERY_TIME"]
    preset, mapping, rtype = suggest_mapping(headers)
    assert preset == "indiamart" and rtype == "enquiry" and mapping["phone"] == "SENDER_MOBILE"


def test_generic_headers_get_a_suggestion():
    preset, mapping, rtype = suggest_mapping(["Party Name", "GSTIN/UIN", "Mobile No", "Pin Code", "Invoice Date"])
    assert preset is None and rtype is None
    assert mapping == {"company_name": "Party Name", "gstin": "GSTIN/UIN", "phone": "Mobile No",
                       "pin": "Pin Code", "interaction_date": "Invoice Date"}


def test_apply_mapping_cleans_and_skips_with_reasons():
    rows = [
        {"Party": "Nova Drones Pvt Ltd", "GST": GOOD_GSTIN, "Mobile": "+91 98450 12345", "Pin": "560058"},
        {"Party": "", "GST": "", "Mobile": "9845012345", "Pin": ""},
        {"Party": "No Contact Traders", "GST": "", "Mobile": "", "Pin": ""},
        {"Party": "Nova Drones Pvt Ltd", "GST": GOOD_GSTIN, "Mobile": "+91 98450 12345", "Pin": "560058"},
    ]
    records, skipped = apply_mapping(rows, {"company_name": "Party", "gstin": "GST", "phone": "Mobile", "pin": "Pin"}, "order")
    assert len(records) == 1
    r = records[0]
    assert r["pan"] == "AABCU9603R" and r["district"] == "Bengaluru Urban" and r["state"] == "Karnataka"
    assert [s["line"] for s in skipped] == [3, 4, 5]
    assert "Duplicate" in skipped[-1]["reason"]


def test_apply_mapping_rejects_bad_input():
    with pytest.raises(ValueError):
        apply_mapping([], {"company_name": "x"}, "invoice")
    with pytest.raises(ValueError):
        apply_mapping([], {"phone": "x"}, "order")


def _csv(text: str):
    return {"file": ("leads.csv", io.BytesIO(text.encode()), "text/csv")}


INDIAMART_CSV = (
    "SENDER_NAME,SENDER_COMPANY,SENDER_MOBILE,SENDER_EMAIL,SENDER_PINCODE,QUERY_PRODUCT_NAME,QUERY_TIME\n"
    "Ravi Kumar,Skyline Aero Works,+91-9900011122,ravi.k@gmail.com,560058,Flight Controller,2026-11-20 10:15:00\n"
    "Asha,,9900011133,,411001,LiPo Battery,2026-11-21 11:00:00\n"
    ",,,,,,\n"
)


def test_preview_then_import_csv(small_client):
    preview = small_client.post("/api/v1/import/preview", files=_csv(INDIAMART_CSV))
    assert preview.status_code == 200, preview.text
    body = preview.json()
    assert body["preset"] == "indiamart" and body["rows_total"] == 2 and len(body["sample"]) == 2

    before = small_client.get("/api/health").json()["records"]
    result = small_client.post("/api/v1/import", files=_csv(INDIAMART_CSV))
    assert result.status_code == 200, result.text
    out = result.json()
    assert out["rows_added"] == 2 and out["record_type"] == "enquiry" and out["import_id"] == "IMP-0001"
    assert small_client.get("/api/health").json()["records"] == before + 2
    hits = small_client.get("/api/search", params={"q": "Skyline Aero"}).json()["results"]
    assert hits and hits[0]["name"].startswith("Skyline")
    assert small_client.get("/api/v1/imports").json()[0]["rows_added"] == 2


def test_import_excel(small_client):
    openpyxl = pytest.importorskip("openpyxl")
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.append(["Party Name", "GSTIN/UIN", "Mobile No", "Pin Code", "Invoice Date"])
    sheet.append(["Deccan Robotics LLP", GOOD_GSTIN, "9811122233", "560073", "15-11-2026"])
    buf = io.BytesIO()
    book.save(buf)
    files = {"file": ("customers.xlsx", io.BytesIO(buf.getvalue()),
                      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
    out = small_client.post("/api/v1/import", files=files, data={"record_type": "order"})
    assert out.status_code == 200, out.text
    assert out.json()["rows_added"] == 1 and out.json()["format"] == "excel"


TALLY_XML = f"""<?xml version="1.0"?>
<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA>
 <TALLYMESSAGE><LEDGER NAME="Shree Ganesh Electronics" RESERVEDNAME="">
   <PARENT>Sundry Debtors</PARENT><PARTYGSTIN>{GOOD_GSTIN}</PARTYGSTIN>
   <LEDGERMOBILE>9845098450</LEDGERMOBILE><PINCODE>560002</PINCODE><LEDSTATENAME>Karnataka</LEDSTATENAME>
   <ADDRESS.LIST><ADDRESS>12, SP Road</ADDRESS></ADDRESS.LIST>
 </LEDGER></TALLYMESSAGE>
 <TALLYMESSAGE><LEDGER NAME="Electricity Charges"><PARENT>Indirect Expenses</PARENT></LEDGER></TALLYMESSAGE>
</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>"""


def test_import_tally_xml_keeps_only_debtors(small_client):
    files = {"file": ("ledgers.xml", io.BytesIO(TALLY_XML.encode()), "application/xml")}
    preview = small_client.post("/api/v1/import/preview", files=files).json()
    assert preview["format"] == "tally_xml" and preview["preset"] == "tally_ledger"
    files = {"file": ("ledgers.xml", io.BytesIO(TALLY_XML.encode()), "application/xml")}
    out = small_client.post("/api/v1/import", files=files, data={"parent_filter": "Sundry Debtors"}).json()
    assert out["rows_added"] == 1 and out["rows_skipped"] == 1


def test_import_errors_are_clear(small_client):
    assert small_client.post("/api/v1/import/preview", files=_csv("")).status_code == 400
    bad = {"file": ("old.xls", io.BytesIO(b"\xd0\xcf\x11\xe0"), "application/vnd.ms-excel")}
    assert "xlsx" in small_client.post("/api/v1/import/preview", files=bad).json()["detail"]
    r = small_client.post("/api/v1/import", files=_csv("Name,City\nA,B\n"))
    assert r.status_code == 422                       # no record_type for an unknown layout
    r = small_client.post("/api/v1/import", files=_csv("Name,City\nA,B\n"),
                          data={"record_type": "order", "mapping": json.dumps({"company_name": "Nope"})})
    assert r.status_code == 422 and "Nope" in r.json()["detail"]


def test_upload_size_limit(small_client, monkeypatch):
    monkeypatch.setenv("MAX_UPLOAD_MB", "0")
    assert small_client.post("/api/v1/import/preview", files=_csv(INDIAMART_CSV)).status_code == 413


def test_m1_sample_files_import_without_mapping():
    """M1's sample exports (backend/eval/samples) are recognised and fully usable."""
    from pathlib import Path

    from importers import read_file
    samples = Path(__file__).resolve().parents[1] / "eval" / "samples"
    for name, preset, rtype in [("tally_sales_register.csv", "tally_sales_register", "order"),
                                ("indiamart_leads.csv", "indiamart_export", "enquiry"),
                                ("customers.xlsx", None, "gst")]:
        _, headers, rows = read_file(name, (samples / name).read_bytes())
        found, mapping, suggested = suggest_mapping(headers)
        assert found == preset, name
        records, _ = apply_mapping(rows, mapping, suggested or rtype)
        assert len(records) == len(rows) > 0, name


def test_cors_allows_the_website_from_devices_on_the_wifi(small_client):
    for origin in ("http://localhost:5173", "http://192.168.1.20:5173", "http://10.0.0.7:4173"):
        r = small_client.get("/api/health", headers={"Origin": origin})
        assert r.headers.get("access-control-allow-origin") == origin, origin
    for origin in ("http://evil.example.com", "http://192.168.1.20:9999", "http://192.168.1.20:5174"):
        r = small_client.get("/api/health", headers={"Origin": origin})
        assert "access-control-allow-origin" not in r.headers, origin


def test_core_routes_also_answer_under_api_v1(small_client):
    for path in ("/health", "/territory", "/leads", "/review", "/search?q=a"):
        old, new = small_client.get("/api" + path), small_client.get("/api/v1" + path)
        assert new.status_code == old.status_code == 200, path
