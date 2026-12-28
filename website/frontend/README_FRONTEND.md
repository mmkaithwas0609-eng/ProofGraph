# ProofGraph frontend (Member 3)

Needs Node.js 20 or newer.

    cd proofgraph/frontend
    npm ci
    npm run dev          # http://localhost:5173
    npm test             # code tests
    npm run coverage     # tests plus a coverage table

On Windows PowerShell, type `npm.cmd` if plain `npm` is blocked.

To open it on a phone (demo data only): put both on the same Wi-Fi, run
`npm run dev -- --host`, and open the "Network" address it prints.

`npm ci` may report vulnerabilities in the testing tools. Do not run `npm audit fix --force`.

## Putting the downloaded files in place

Keep `place_files.py` in the same folder as the downloads and run:

    python place_files.py path/to/proofgraph/frontend

## Demo data or real backend

| Want | Do |
|---|---|
| Day 4: use the backend | in `src/api.js` set `USE_MOCKS = false` |
| Switch during the demo | browser console: `useMocks(true)` / `useMocks(false)` |
| Undo the console switch | `useMocks(null)` |

The console switch is remembered by the browser and beats the code value.
If the header still says "Demo data" after Day 4, run `useMocks(null)`.

When the backend fails (down, error, wrong shape, or no answer in 1.8 s) the screens
show saved demo data with a yellow notice. Review and erase are then switched off,
so nothing ever looks saved when it was not.

## Agree these with the team before Day 4

1. **Build filter strings** (M2, M4): the frontend sends `Drone build`, `AMR build`,
   `3D-printer farm`, `Factory automation`. Change them in `src/config.js`.
2. **Noise range** for `/api/dataset/regenerate` (M1): the form assumes 0 to 1.
3. **Unknown account** (M4): return HTTP 404.
4. **CORS** (M4): allow `http://localhost:5173`, methods GET and POST, header Content-Type.
5. **Demo script 0:00** says "show Acme's five raw records". Section 6 has no endpoint for
   raw records. The brief shows record counts, and record IDs under each fact.
6. **Mocks** (M4): demo data lives in `src/mocks/`, written from the section 6 shapes.
   `backend/mocks/` is not read.

## Member 3 checklist (build plan section 8)

| Item | Where | Status |
|---|---|---|
| Vite React app, routing between 8 pages, `api.js` on mocks | `App.jsx`, `api.js` | Done (mocks are in `src/mocks/`) |
| Search: one box, 6 digits goes to Territory | `Search.jsx` | Done |
| Brief: name, badge + confidence, stage, pitch card, claim rows, tap for sources | `Brief.jsx` | Done |
| Territory: PIN/district + build filters, ranked list, opens brief | `Territory.jsx` | Done |
| Accuracy: ProofGraph vs naive bars (Recharts), error list | `Accuracy.jsx` | Done |
| Review, Privacy, Leads: lists and buttons | those pages | Done |
| Roadmap: grey cards for offline, voice, natural-language search, connectors | `Roadmap.jsx` | Done |
| Day 4: set `USE_MOCKS` to false, fix field mismatches | `api.js` | **To do with Member 4** |
| Full click-through with no backend | | Checked in Chromium |
| Reads well at 390 px and on a laptop | | Checked in Chromium |
| Every request has loading and empty states | | Checked against a stand-in server |

Git: commit on branch `m3-frontend`; Member 4 merges.

## Demo-day notes

* Press `/` on any screen to jump to search when a panelist gives a name or PIN.
* Open on the Search screen: its animation tells the "five strangers, one customer" story,
  and the button replays it.
* Demo companies and people are invented. The accuracy numbers in demo mode are the
  placeholder examples from the plan and the screen says so. Quote only live numbers.
* Personal data on the brief stays hidden until its row is tapped.
* Reload the page to restore demo data after erasing or labelling.
* The review "before → after" and the erase flow must be rehearsed once on the real backend.
