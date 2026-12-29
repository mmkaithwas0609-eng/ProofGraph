# ProofGraph

Team MARSZ · Code Red '26 · Think Robotics PS 01. Every customer fact, with its proof.

The site opens on **real public data** and can switch to a synthetic test set. A line at the top of every page says which one is showing.

| Data | What it holds | Used for |
|---|---|---|
| **Real** (default) | 2,012 company registrations from the Udyam register (data.gov.in) and 116 drone bids from 22 GeM buyers | Search, leads, territory, graph, alerts, Ask |
| **Synthetic** (`demo600`) | 600 invented records with a known answer key | Accuracy: 98.8% of true matches found, 0.75% wrong merges |

Public sources hold no orders, GSTINs, phone numbers or emails, so the real view shows none. Accuracy cannot be measured on real
companies, because nobody publishes an answer key for them.

**If something fails:** real data cannot load → the backend serves synthetic data and says why. The backend is down → each page
shows its built-in synthetic copy. No Ollama → Ask shows the closest records word for word.

![Home screen](docs/screenshots/desktop-home.png)

| Customer brief | Accuracy |
|---|---|
| ![Brief](docs/screenshots/desktop-brief.png) | ![Accuracy](docs/screenshots/desktop-accuracy.png) |

## How it works (the glass box)

The site opens on a landing page. **Open the app** leads to the dashboard, and the menu group "How it works" shows
every score being made, with live numbers from the same engine:

| Page | What to show a judge |
|---|---|
| Pipeline | One company through collect, clean, match, claims, show |
| Scoring Lab | "Worked example": same phone + near-identical name, z = 5, p = 0.993, merge. Switch clues on and off; compare learned weights |
| Confidence Lab | Drag a source's age and watch the confidence fall |
| Knowledge graph | A live 3D scene. Replay shows the records joining link by link; Whole network shows every customer, click one to go inside |
| Segments | Value, missing parts and alerts by city, build, stage or source |
| Alerts | Three planted false merges. Split them and the false-merge rate falls from 0.75% to 0% |
| Live upload | "Orders that raise alerts": 6 rows, 2 new alerts, counts before and after |
| Simulator | Switch the false-merge guard off; run the benchmark on 15 datasets |

An 8-minute order: Pipeline, Scoring Lab, Confidence Lab, Knowledge graph, Alerts (split one), Live upload, Segments,
Simulator. **Live upload → Start the demo again** puts the data back afterwards.

**Pause motion** (bottom of the menu) stops every animation, for a slow laptop or projector.

Endpoints, formulas and design choices: [`docs/HOW_IT_WORKS.md`](docs/HOW_IT_WORKS.md).

**Which data loads?** Real data, from `backend/data/records_real.csv`. To start on another set, put `DATASET=demo600` or
`DATASET=full` in `backend/.env`. Each set has its own database file.

**Refresh the real data:** download the Udyam list from https://www.data.gov.in/resource/list-msme-registered-units-under-udyam, then
run `python build_real.py "C:\path\to\file.csv"` in `backend`.

## Put it online (Vercel)

In PowerShell, from the `website` folder:

```powershell
npx.cmd vercel login
npx.cmd vercel --prod
```

Accept the suggested answers. The last command prints the site's address. No settings or database are needed. On the hosted copy, uploads,
labels and sign-ins are temporary, and Ask runs without a language model because Ollama only runs on a laptop.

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

## How the Ask page and Model Comparison work

Ask reads scored claims from the active dataset, including rows uploaded during the session; the synthetic claims stub is test-only.
W1's rules set confidence and state. Local keyword/vector search finds those facts, and the grounded answer keeps only cited, checked sentences.
When Ollama is unavailable, Ask labels its real keyword-only results; a genuine backend failure is separately labeled saved demo data.
Model Comparison shows saved benchmark reports from each laptop; no laptop reports are committed, so the table is empty until runs are saved.
Run a benchmark on each laptop and keep both JSON reports in `backend/eval/benchmark_results`.
**Local check (2026-12-29):** Ollama lists the required local models. On the unchanged 30-question set, the pre-fix baseline was hit@8 29/30, groundedness 40.2%, faithfulness 44.0%, and answer accuracy 8/30.
After structured answers, Nomic task prefixes, and normalized grounding checks, it measured hit@8 28/30, groundedness 75.6%, faithfulness 69.6%, accuracy 19/30, and median 4.66 seconds.
Seven answers used the separate “Direct from records” fallback; they are not counted as correct LLM answers.
An untouched 15-question holdout, evaluated once after the fixes, measured hit@8 10/15, groundedness 73.3%, faithfulness 66.2%, accuracy 4/15, and median 4.25 seconds; it has no pre-fix score by design.
The Simulator uses `/api/v1/simulate` in memory and does not change the loaded dataset; the nine How-it-works pages do not need that router.
Sign-in is off by default (`REQUIRE_SIGN_IN=0` when unset). If enabled, Ask, benchmark runs, uploads, and alert decisions require login.
The auth router manages signup, signin, signout, and sessions; judges can use the demo without an account under the default setting.

## Demo controls

| Want | Do |
|---|---|
| Make the shipped dataset again | `cd backend` then `python generator.py --seed 10 --records 3000 --noise 0.35 --output data`, delete `data/proofgraph.db`, restart |
| A different size or mess level | Same command with another `--records` (80–5000), `--seed` or `--noise` (0–0.8) |
| Smaller dataset from the dashboard | Accuracy page → "Test on a new dataset" (uses companies, not records) |
| Back to the shipped dataset | Delete `backend/data/proofgraph.db` and restart the backend |
| Backend down during the demo | Browser console: `useMocks(true)`; undo with `useMocks(null)` |
| Jump to search | Press `/` |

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
`-- frontend/              M3  React + Vite dashboard (8 screens)
```

See [INTEGRATION_REPORT_W1_W2.md](INTEGRATION_REPORT_W1_W2.md) for final integration checks; the original
[INTEGRATION_REPORT.md](INTEGRATION_REPORT.md) is retained.
