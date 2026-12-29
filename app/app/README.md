# ProofGraph rep app (app/)

The phone app for field reps: Today, Search, Brief, Alerts, Review and Settings.
It is an installable web app (PWA) for Android and iPhone, and from AC3 an Android APK.

## Run it on the laptop

```cmd
cd app
npm install
npm run dev -- --host
```

Open http://localhost:5174. The backend must be running on port 8001 (`start_backend.bat`).

## Run it on a phone (same Wi-Fi)

1. Start the backend for the network: `python -m uvicorn main:app --host 0.0.0.0 --port 8001` (in `backend\`, venv active), or just run `start_backend.bat`.
2. Run `npm run dev -- --host` here and open the `Network:` address it prints (for example `http://192.168.1.20:5174`) on the phone.
3. On Windows Firewall prompts, allow Python and Node on **Private networks**.

The app finds the server by itself (same laptop, port 8001). To change it: the gear at the top right opens Settings, then Server address, then Test connection.

## What the rep sees

| Screen | What it does |
|---|---|
| Today | Customers ranked by priority = 45% importance + 40% recency (halves every 30 days) + 15% buying stage. The top 20 have their merges checked for false merges first, and each shows the result |
| Search | Hybrid search in one pass: keyword + meaning + spelling, with the time taken; typos are fine. Below it, upload a file and see every row's result, priority and merge check, then **download it as Excel or CSV** |
| Brief | The pitch, then the merged rows in the order they joined with the clue that joined each, then every fact with a stamp |
| Alerts | Suspected false merges; Split or Keep |
| Review | One doubtful pair at a time |

On real public data (the default) Today is led by live government tenders; start the backend with `DATASET=demo600` to show
orders, merges and planted false merges. Today refreshes by itself when the data changes on the server.

## Look and feel

The look (the website team's original dark design) is in `src/theme.css`, loaded last; change colours and fonts
there and every screen follows. Stamps live in `src/components/Badge.jsx`, icons in `src/components/Icon.jsx`.

## Upload data (on the Search page; ⇪ in the header jumps there)

- **Demo data:** tap one of the five sample files (they ship with the app in `public/samples/`).
  "Orders that raise alerts" is built to cause 2 false merges; the Tally ledgers sample adds 20 rows (5 new customers).
- **Your own file:** .csv, .xlsx or Tally .xml → check the columns → Import.
- **What it did:** every row, the customer it joined and the clue, that customer's priority and rank, and the merge
  check (customers touched by the upload are checked in priority order). **Download Excel** or **Download CSV**.
- **Recent uploads:** tap one to see its analysis again.
- **Put the starting data back:** removes every upload, review answer and alert decision made during the demo.
- Needs the real server: switch off "Demo data" in Settings first.

## Build the Android APK

Needs Node 22+ and Android Studio (opened once). Then:

```cmd
cd app
scripts\build_apk.bat
```

Result: `app\ProofGraph-debug.apk`. Full guide: `docs\ANDROID_APK.md`.

## Checks

```cmd
npm run lint
npm test
npm run build
```

| Owner | Files |
| --- | --- |
| A1 | `App.jsx`, `api.js`, `styles.css`, `screens/Today`, `Search`, `Brief`, `Placeholder`, `components/Badge`, `TabBar` |
| A2 | set-up and PWA (`package.json`, `vite.config.js`, `index.html`, `main.jsx`, icons), `settings.js`, `i18n.js`, `install.js`, `notify/`, `screens/Settings`, `base.css` |
