# Changelog

Every 2-hour block of the Code Red '26 finale is one tagged release.

## c02 — Import your own data

**M1 (data)**
- Sample exports in `backend/eval/samples/`: Tally sales register (CSV), IndiaMART leads (CSV),
  customer master (Excel), made by `python -m eval.make_samples`.

**M2 (matching)**
- `ai/features.py`: one numeric feature row per record pair (GSTIN, PAN, phone, domain, name scores, PIN, age),
  ready for the learned matcher in C3.

**M3 (frontend)**
- Import screen: drop a CSV, auto-matched columns, 10-row preview, record type, import.

**M4 (backend, DevOps)**
- `POST /api/v1/import/preview`, `POST /api/v1/import`, `GET /api/v1/imports` for CSV, Excel and Tally XML,
  with IndiaMART and Tally presets, value cleaning and per-row skip reasons (`docs/IMPORT.md`).
- Numbered SQL migrations for SQLite and PostgreSQL; `tenant_id` on every data table.
- Routes in `backend/api/`, app factory, `settings.py` (+ `backend/.env`).

**Integration fixes**
- Presets for M1's two sample CSV layouts, so all three samples import with no manual mapping
  (200 rows join the existing 550 accounts, no duplicates).
- Import screen: columns marked "Not in this file" are no longer sent (the API rejected them);
  added a record-type picker; reads `rows_added` / `rows_skipped` from the API.
- `api.js` model call re-aligned with `GET /api/v1/model` (lost when the C2 `api.js` replaced C1's).
- Removed a `sys.path` hack in `test_features.py` that failed lint (pytest already sets the path).

## c01 — Fix and foundation

**M1 (data)**
- Restored the shipped dataset: 3,000 records, 20 cities, seed 10, noise 0.35 (the Dec 13 commit had 155).
- `DATASET=full|demo` presets in `generator.py` (`python generator.py --dataset demo`).
- Added `data/records_demo.csv` / `data/truth_demo.csv` (300 records) for hosting.

**M2 (matching)**
- Accuracy baseline in `backend/eval/baseline.json`: 99.69% match, 0.0% false merges
  (naive matching: 99.0% false merges). Rebuild it with `python eval/make_baseline.py`.

**M3 (frontend)**
- ESLint + Prettier (`npm run lint`, `npm run format`), README screenshots.
- Frontend calls aligned with the backend's `/api/v1/model` and `/api/v1/import` responses.

**M4 (backend, DevOps)**
- CI on every pull request: ruff + pytest (backend), lint + vitest + build (frontend).
- Root cause of the 155-record dataset fixed: `db.py` reads the data folder at call time, and
  regenerate never overwrites the shipped CSVs; CI fails if tests change them.
- LICENSE, CONTRIBUTING, pull request and issue templates, `.editorconfig`, full `.gitignore`;
  `.vscode/` removed from git.

**Integration fixes**
- `baseline.json` was first computed on raw CSV rows, which the resolver cannot read (91.0%);
  now computed through the app's own pipeline, so it matches the Accuracy page (99.69%).
- The Import page route was removed from `App.jsx` for this block (its page file is M3's C2 work).
