# ProofGraph rep app

Team MARSZ · Code Red '26 (BMSIT&M) · Think Robotics PS 01.
The phone app for field reps. **Today** says who to approach next (recent and important customers first, with their
merges checked for false merges first). **Search** finds any customer in milliseconds, typos included; upload a file on the same page to see what each row joined, its priority and merge check, and download that as Excel or CSV. **Brief** shows which
rows were merged and the clue that joined each one, and every fact carries a stamp (Confirmed, Probable, Unknown, Stale).

| Folder | What it is |
|---|---|
| `app/` | The app: an installable web app (PWA) for Android and iPhone, and an Android APK. Details in [app/README.md](app/README.md) |
| `backend/` | The FastAPI server the app reads: matching, confidence, false-merge alerts, imports |

## Run it on one laptop (Windows)

Needs Python 3.11+ and Node.js 22+. Double-click `start_all.bat`, or from Command Prompt:

```
cd ProofGraph_App
start_all.bat
```

The app opens at http://localhost:5174 (API docs: http://localhost:8001/docs).

The server starts on real public data (Udyam registrations and GeM drone bids). To start on the synthetic
600-row demo set, with orders and planted false merges, put `DATASET=demo600` in `backend\.env`.

## Show it on a phone

1. Phone and laptop on the same Wi-Fi (or the phone's hotspot).
2. Run `start_all.bat`, and allow ports 8001 and 5174 when Windows Firewall asks (Private networks).
3. On the phone open `http://<laptop-IP>:5174` (the IP is printed at the end of `start_all.bat`).
4. In the app: Settings, set the server to `http://<laptop-IP>:8001`, Save.

The server accepts the app from any private-network address (192.168.x.x, 10.x.x.x, 172.16–31.x.x).
To turn that off, put `ALLOW_LAN=0` in `backend\.env`.

## Android APK

```
cd app
npm install
scripts\build_apk.bat
```

## Checks

CI runs two jobs on every pull request: backend (ruff + pytest) and app (eslint + prettier + vitest + build).
