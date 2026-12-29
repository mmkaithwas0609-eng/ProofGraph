# ProofGraph

Team MARSZ · Code Red '26 · Think Robotics PS 01. Every customer fact, with its proof.

The website answers three questions for a sales manager: **who should my reps approach next**, **can I trust this
customer record**, and **how were its rows merged**.

| Page | What it is for |
|---|---|
| **Priority** | Customers ranked by how recent and how important they are. The top 20 have their merges checked for false merges first, and each shows the result |
| **Search** (find or upload) | Hybrid search in one pass: keyword (BM25 + GSTIN, PAN, phone, PIN) + meaning (names in any order) + spelling (character vectors), no language model, so it answers in milliseconds. Below it, upload a CSV, Excel or Tally file: every row's result (joined which customer, by which clue), that customer's priority, and the merge check, with **Excel and CSV downloads** |
| **Customer** | The pitch, the merged rows in the order they joined with the clue that joined each one, and every fact with a confidence stamp |
| **Alerts** | Suspected false merges with the two sides; Split or Keep |
| **Review** | One doubtful pair at a time; each answer teaches the matcher |
| **How it works** | The four rules (priority, search, merging, confidence) with live numbers from the server |

It shares its design with the ProofGraph rep app: the dark look with red highlights, the same fonts, confidence badges and components.

![Priority](docs/screenshots/priority.png)

| Customer: merged rows | After an upload |
|---|---|
| ![Customer](docs/screenshots/customer.png) | ![Upload analysis](docs/screenshots/upload-analysis.png) |

The site opens on **real public data** (2,012 Udyam registrations and 116 drone bids from 22 GeM buyers). Public sources hold
no orders, GSTINs, phones or emails, so on real data the priority list is led by live tenders. To demo merges, false merges
and orders, start on the synthetic 600-row set: put `DATASET=demo600` in `backend\.env`.

**Refresh the real data:** download the Udyam list from https://www.data.gov.in/resource/list-msme-registered-units-under-udyam, then
run `python build_real.py "C:\path\to\file.csv"` in `backend`.

## API used by the website

| Endpoint | What it returns |
|---|---|
| `GET /api/v1/priority` | Ranked customers with importance, recency and stage, and the merge check for the top 20 |
| `GET /api/v1/find?q=` | Hybrid search results with the keyword, meaning and spelling scores and the time taken |
| `GET /api/v1/account/{id}` | The customer brief: pitch and facts with confidence |
| `GET /api/v1/account/{id}/merge` | Merged rows in joining order, each with the clues for and against |
| `GET /api/v1/alerts`, `/alerts/stream` | Open false-merge alerts, live |
| `POST /api/v1/import`, `/dataset/demo600` | Upload a file; put the starting data back |
| `GET /api/v1/imports/{id}/analysis` (`.xlsx`, `.csv`) | What an upload did: every row's customer, clue, priority and merge check; as Excel or CSV |

Formulas and design choices: [`docs/HOW_IT_WORKS.md`](docs/HOW_IT_WORKS.md).

## Put it online (Vercel)

In PowerShell, from the `website` folder:

```powershell
npx.cmd vercel login
npx.cmd vercel --prod
```

Accept the suggested answers. The last command prints the site's address. No settings or database are needed. On the hosted copy, uploads,
labels and alert decisions are temporary. Nothing needs a language model, so the hosted copy works the same as a laptop.

## Run on Windows (easiest)

Install once:

1. **Python 3.11 or newer**: https://www.python.org/downloads/ — tick **"Add python.exe to PATH"** in the installer.
2. **Node.js 20 or newer** (LTS): https://nodejs.org

Then double-click **`start_all.bat`**. Two windows open (API and dashboard) and the browser opens
http://localhost:5173 after about 25 seconds. The first run takes a few minutes because it installs packages.

To stop: close both black windows (or press `Ctrl + C` in each).

## Run on Windows by hand (PowerShell)

Window 1, backend:

```powershell
cd proofgraph\backend
python -m venv venv
venv\Scripts\activate
python -m pip install -r requirements.txt
python -m uvicorn main:app --port 8000
```

If `activate` is blocked, run this once and try again:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

Window 2, dashboard:

```powershell
cd proofgraph\frontend
npm.cmd ci
npm.cmd run dev
```

Open http://localhost:5173 (dashboard) and http://localhost:8000/docs (API).

## Run on Linux / macOS

```bash
cd proofgraph/backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python -m uvicorn main:app --port 8000
```

```bash
cd proofgraph/frontend
npm ci
npm run dev
```

## Tests

```bash
cd backend && python -m pytest -q
cd frontend && npm test
```

## Deploy on Vercel: details

To deploy from GitHub instead of the command line, import the repository in Vercel and set **Root Directory** to `website`. `vercel.json` builds the FastAPI backend and the Vite frontend as two services and sends `/api/*` to the backend. No database is needed. To keep changes to the *synthetic* data between visits, set `DATABASE_URL` to a PostgreSQL connection string (for Supabase, the transaction pooler with SSL). The real data is always loaded from its file.

For the optional browser Supabase client, also set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in Vercel's project environment. Local values go in `frontend/.env.local`; use `frontend/.env.example` as a template. These `VITE_` values are public in the browser bundle: never put a Supabase secret/service-role key in them.

Settings for a shared deployment (backend environment):

| Name | Value | Why |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | optional; keeps changes to synthetic data between visits |
| `DATASET` | `real` | the set shown first; viewers can switch |
| `REQUIRE_SIGN_IN` | `1` | visitors can read, but only signed-in people can change data |
| `SIGNUP_CODE` | a word you choose | only your team can create accounts |

No API keys are needed. Vercel ends long requests, so the alert stream reconnects there; if it cannot, the page asks
every 3 seconds instead.

Do not commit the database connection string or `.env.local`. Local development continues to use `backend/data/proofgraph.db`.

## Demo controls

| Want | Do |
|---|---|
| Make the shipped dataset again | `cd backend` then `python generator.py --seed 10 --records 3000 --noise 0.35 --output data`, delete `data/proofgraph.db`, restart |
| A different size or mess level | Same command with another `--records` (80–5000), `--seed` or `--noise` (0–0.8) |
| Back to the shipped dataset | Delete `backend/data/proofgraph.db` and restart the backend |
| Backend down during the demo | Settings (gear) → Demo data: the site shows saved sample replies |

`/api/dataset/regenerate` overwrites `backend/data/records.csv` and `truth.csv`. Commit them first if you want to keep them.

## Folder structure and owners

```text
proofgraph/
|-- start_all.bat, start_backend.bat, start_frontend.bat   M4  Windows launchers
|-- backend/
|   |-- main.py            M4  FastAPI routes, CORS
|   |-- schemas.py         M4  section 6 response shapes
|   |-- db.py              M4  SQLite, M1 -> M2 record adapter, cached engine state
|   |-- search.py          M4  search, account brief, territory, leads
|   |-- rep.py                 priority list, hybrid search, merge trace
|   |-- privacy.py         M4  find and erase a person, DPDP receipts
|   |-- common.py          M2  name, PAN, PIN, GSTIN rules
|   |-- resolver.py        M2  evidence points, staged merges, review queue
|   |-- claims.py          M2  confidence, states, build gap, stage
|   |-- generator.py       M1  synthetic messy dataset + answer key (20 cities, --records)
|   |-- metrics.py         M1  match rate, false-merge rate, naive baseline
|   |-- data/              records.csv + truth.csv (M1), builds.json + pin_district.json (M2),
|   |                      product_aliases.json + prices.json (M4), proofgraph.db (auto-created)
|   |-- mocks/             M4  one real response per endpoint
|   |-- reports/           M1  audit and naive-baseline reports
|   `-- tests/             each owner's tests + test_api.py (M4)
`-- frontend/                  React + Vite website (6 pages), same design as the rep app
```

See [INTEGRATION_REPORT_W1_W2.md](INTEGRATION_REPORT_W1_W2.md) for final integration checks; the original
[INTEGRATION_REPORT.md](INTEGRATION_REPORT.md) is retained.
