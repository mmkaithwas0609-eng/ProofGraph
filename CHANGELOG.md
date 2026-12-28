# Changelog

Every 2-hour block of the Code Red '26 finale is one tagged release.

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
