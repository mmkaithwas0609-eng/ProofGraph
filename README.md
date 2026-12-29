# ProofGraph

**Every customer fact, with its proof.**

Team MARSZ · Code Red '26 · Think Robotics PS 01

![The ProofGraph website and rep app](docs/images/cover.jpg)

One buyer can reach a company through an order, an enquiry, a website visit and a government tender, spelled differently each time. In the records they look like four strangers.

ProofGraph joins those records into one customer. For every fact it shows **where it came from, how old it is and how sure we are**. When a join looks wrong, it says so and lets a person decide.

- **The website** is for the sales manager: who to approach, which records to trust, and which merges need a decision.
- **The app** is for the field rep: the same answers on a phone, before walking into a meeting.

## What it does

| Feature | In plain words |
|---|---|
| **Priority list** | Ranks customers by importance, how recent they are and their buying stage |
| **Customer brief** | What to pitch, every known fact, and the records behind it |
| **Search that forgives typos** | Finds a company by name, GSTIN, phone or PIN, even when it is misspelled |
| **Upload and match** | Takes CSV, Excel or Tally files, and explains which customer each row joined and why |
| **False-merge alerts** | Warns live when two different companies may have been joined by mistake |
| **Review** | Asks a person about pairs it is unsure of, and uses the answer |

No AI model decides any of this. Every score comes from fixed rules that you can read on the **How it works** page.

## The website

### Priority: who to approach first
![Priority page](docs/images/website-priority.jpg)

The top 20 customers have their merges checked first, so a possible mistake shows up before a visit.

### Customer: the pitch and the proof
![Customer page](docs/images/website-customer.jpg)

**Merged rows** lists the records in the order they joined, with the clue that joined each one. Click a confidence stamp to see every source behind it:

![Why this score](docs/images/website-proof.jpg)

### Search and upload
| Search: "Helois robotcs" still finds Helios Robotics | Upload: what the file changed |
|---|---|
| ![Search](docs/images/website-search.jpg) | ![Upload result](docs/images/website-upload.jpg) |

### Alerts, Review and How it works
| Alerts: split a wrong merge, or keep it | Review: decide on a doubtful pair |
|---|---|
| ![Alerts](docs/images/website-alerts.jpg) | ![Review](docs/images/website-review.jpg) |

![How it works](docs/images/website-how.jpg)

## The rep app

An installable web app for Android and iPhone, which can also be built as an Android APK. Recent briefs are saved on the phone, so they still open without a connection.

| Today | Customer brief | Why this score |
|---|---|---|
| ![Today](docs/images/app-priority.jpg) | ![Brief](docs/images/app-customer.jpg) | ![Proof](docs/images/app-proof.jpg) |

| Search | Alerts | Upload result |
|---|---|---|
| ![Search](docs/images/app-search.jpg) | ![Alerts](docs/images/app-alerts.jpg) | ![Upload](docs/images/app-upload.jpg) |

The menu, Today and Alerts are also available in Hindi and Kannada.

## How it works

```mermaid
flowchart LR
    A[Orders, enquiries, GST,<br>Udyam, tenders, visits] --> B[Clean names,<br>phones and PINs]
    B --> C[Score the clues<br>between two records]
    C -->|sure| D[One customer]
    C -->|unsure| E[Review by a person]
    D --> F[Facts with<br>confidence]
    D --> G[False-merge check]
    G -->|suspicious| H[Alert: split or keep]
    F --> I[Website and app]
```

**1. Joining records.** Each clue adds or removes points: same GSTIN +9, same phone +6, very different names −4. Two different PANs are never joined.

```
z = sum of clues − 6        p = 1 / (1 + e^−z)        join when p ≥ 0.90 and there are 2 points of evidence
```

**2. Confidence in a fact.** Every source has a reliability and loses strength as it ages. An order counts for more than a website visit, and several sources that agree raise the confidence.

```
confidence = 1 − Π (1 − reliability × 0.5^(age ÷ half-life))
```

| Stamp | Meaning |
|---|---|
| Confirmed | 0.85 or more |
| Probable | 0.50 to 0.84 |
| Unknown | below 0.50 |
| Stale | every source is too old |

**3. Priority.** `100 × (0.45 × importance + 0.40 × recency + 0.15 × buying stage)`

**4. Search.** `0.45 × keyword + 0.25 × meaning + 0.30 × spelling`, with no language model.

## The data

| | Real public data (opens first) | Synthetic test data |
|---|---|---|
| **Contains** | 2,012 Udyam registrations in Bengaluru and 116 drone bids from 22 GeM buyers | 600 invented records with a known answer key |
| **Good for** | Showing it on real companies and tenders | Showing orders, merges and planted mistakes |
| **Source** | [data.gov.in](https://www.data.gov.in/resource/list-msme-registered-units-under-udyam) and [GeM](https://bidplus.gem.gov.in/all-bids), read in December 2026 | `backend/generator.py` |

Public sources hold no orders, GSTINs or phone numbers, so the real view shows none. **Most screenshots here use the synthetic data**, so the companies, phones and emails in them are invented. This is the real view:

![Real public data](docs/images/website-priority-real.jpg)

### Results on the synthetic test data
| | ProofGraph | Joining on any shared key |
|---|---|---|
| Wrong merges | **0.75%** | 57.1% |
| True matches found | **98.8%** | 100% |

Measured on the 600 starting records. Uploading the "Orders that raise alerts" sample adds mistakes on purpose, so the live figure rises after that.

These are not field results. Real companies have no published answer key, so accuracy on them cannot be measured.

## Run it on Windows

Install [Python 3.11+](https://www.python.org/downloads/) (tick **Add python.exe to PATH**) and [Node.js 22+](https://nodejs.org). Then:

```powershell
git clone https://github.com/mmkaithwas0609-eng/ProofGraph
cd ProofGraph
```

| | Start it | Opens at |
|---|---|---|
| **Website** | `.\website\start_all.bat` | http://localhost:5173 |
| **App** | `.\app\start_all.bat` | http://localhost:5174 |

The first start takes a few minutes while it installs packages. Both can run at the same time. No API keys are needed.

**To show orders and merges,** create a file named `.env` in `website\backend` (or `app\backend`) containing this line, then restart:

```
DATASET=demo600
```

**On a phone:** connect it to the same Wi-Fi as the laptop, start the app, and open `http://<laptop-IP>:5174`. Then open **Settings** in the app and set the server to `http://<laptop-IP>:8001`. The laptop's IP is printed when the app starts.

**Android APK:** needs Android Studio. In `app\app`, run `npm install`, then `scripts\build_apk.bat`.

## What's in this repo

```
ProofGraph/
├── website/              sales manager's website
│   ├── frontend/         React + Vite
│   └── backend/          FastAPI: matching, confidence, alerts, imports
├── app/                  field rep's app
│   ├── app/              React + Vite (PWA), Capacitor for Android
│   └── backend/          the same engine, on port 8001
├── simulation website/   our Round 1 page
└── docs/images/          screenshots
```

**Built with:** Python, FastAPI, SQLite, NumPy, RapidFuzz, React, Vite and Capacitor.

More detail: [website README](website/README.md) · [formulas and endpoints](website/docs/HOW_IT_WORKS.md) · [app README](app/README.md)

## Known limits

- Real company data covers Bengaluru Urban only, and the GeM bids are a snapshot from 29 December 2026.
- The website and app each run their own backend, so an upload in one does not appear in the other.
- The Android APK is built from source; no ready-made file is included here.

## License

MIT. See [website/LICENSE](website/LICENSE).
