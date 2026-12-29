# Importing a seller's own data

ProofGraph reads three kinds of file. In each case the user checks the column mapping first, then imports.

| File | How to get it | Detected as |
| --- | --- | --- |
| CSV or Excel (.xlsx) | Any customer, order or enquiry sheet | `csv` / `excel` |
| IndiaMART leads | IndiaMART Lead Manager > Download leads (CSV) | preset `indiamart`, record type `enquiry` |
| Tally ledgers | Gateway of Tally > Display More Reports > List of Accounts > Export (Alt+E) > XML | preset `tally_ledger`, record type `order` |

## API (for the import screen)

### 1. Preview — `POST /api/v1/import/preview`

Form field `file`. Nothing is saved.

```json
{
  "file_name": "leads.csv", "format": "csv", "rows_total": 2,
  "headers": ["SENDER_NAME", "SENDER_COMPANY", "SENDER_MOBILE", "..."],
  "preset": "indiamart",
  "suggested_mapping": {"company_name": ["SENDER_COMPANY", "SENDER_NAME"], "phone": "SENDER_MOBILE"},
  "suggested_record_type": "enquiry",
  "record_types": ["order", "enquiry", "gst", "udyam", "session", "tender", "job_post"],
  "sample": [{"SENDER_NAME": "Ravi Kumar", "...": "..."}]
}
```

### 2. Import — `POST /api/v1/import`

Form fields:

| Field | Required | Meaning |
| --- | --- | --- |
| `file` | yes | the same file |
| `mapping` | no | JSON `{our_field: header}` or `{our_field: [header, fallback]}`; empty = suggested mapping |
| `record_type` | when no preset | one of `record_types` |
| `parent_filter` | no | Tally only: keep one ledger group, e.g. `Sundry Debtors` |

Our fields: `company_name` (required), `gstin`, `pan`, `phone`, `email`, `pin`, `district`, `state`, `product`, `interaction_date`.

```json
{
  "import_id": "IMP-0001", "file_name": "leads.csv", "format": "csv", "record_type": "enquiry",
  "rows_in": 2, "rows_added": 2, "rows_skipped": 0, "skipped": [], "accounts_after": 412
}
```

Skipped rows come with a spreadsheet line number and a reason
(`No company name`, `No GSTIN, phone, email or PIN to match on`, `Duplicate of an earlier row in this file`).

### 3. History — `GET /api/v1/imports`

Every import, newest first.

## Cleaning rules

- Phone: `+91 98450-12345` → `9845012345` (10 digits, else dropped)
- GSTIN: upper case, checksum checked (invalid → dropped); PAN taken from the GSTIN
- PIN: first 6-digit group (`560 058` → `560058`); district and state filled from the PIN table
- Date: `31/12/2026`, `31-12-2026`, `20261231`, `2026-12-31` (day before month); missing → the dataset's current day

## Errors

| Code | When |
| --- | --- |
| 400 | empty or unreadable file, `.xls` (save as `.xlsx` or `.csv`) |
| 413 | larger than `MAX_UPLOAD_MB` (10) or more than `MAX_IMPORT_ROWS` (20,000) rows |
| 422 | bad mapping, unknown column, no record type, or no usable rows |
