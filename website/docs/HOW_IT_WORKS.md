# How it works: pages, endpoints and formulas (W1)

Rule kept everywhere: AI proposes, evidence decides. Nothing on these pages computes its own score. The clue list comes
from `resolver._evidence_info`, the confidence from `claims.py`, and tests compare both.

## Endpoints

All under `/api/v1`. Reading is open. With `REQUIRE_SIGN_IN=1`, every write needs `Authorization: Bearer <token>`,
except the simulator, which stores nothing.

| Endpoint | Returns |
|---|---|
| `GET /pipeline?account_id=` | counts at each step, and one company traced through them |
| `GET /graph/{account_id}` | `nodes` and `edges`; `match` edges carry `label`, `points`, `p`, `clues` |
| `GET /network` | every account with its record types, alert flag and city, plus pairs waiting for a person |
| `GET /explain/pair?a=&b=` | each clue with its hand-set weight, learned weight and points; `z`, `p`, `decision`, `why` |
| `GET /explain/presets`, `/explain/records?q=` | example pairs and records for the pickers |
| `GET /explain/fact?account_id=&fact=&index=&days_ahead=` | each source with age, reliability, half-life and strength; confidence and state |
| `GET /segments?by=district\|build\|stage\|source` | accounts, records, value, pitches, review pairs, alerts per segment |
| `GET /alerts` | `{alerts, history}` |
| `GET /alerts/stream` | server-sent events: `snapshot` (all open alerts) and `alert` (one new alert) |
| `POST /alerts/{id}/resolve` | body `{"action": "split" \| "keep"}` |
| `POST /upload/live` | multipart `file`, `record_type`; per-row outcome, before and after counts, alerts raised |
| `GET /upload/samples`, `/upload/samples/{name}` | the sample files |
| `POST /dataset/demo600` | puts the 600-row set back (removes uploads and labels) |
| `POST /simulate`, `/simulate/benchmark` | one in-memory run, or 15 |
| `POST /auth/signup`, `/auth/signin`, `/auth/signout`; `GET /auth/me`, `/auth/config` | sign-in |

An alert has `id`, `account_id`, `account_name`, `record_ids`, `trigger`, `title`, `reason`, `probability`, `severity`,
`created_at`, `suggested_action`, `groups`, `district` and `value_at_risk_inr`.

Phones and emails are masked in every reply above except the simulator's, whose people do not exist.

## Match score

    z = -6 + sum of weights        p = 1 / (1 + e^-z)
    merge when p >= 0.90, points >= 2 and the PANs do not conflict

| Clue | Weight | Points |
|---|---|---|
| Same GSTIN / same PAN | +9 / +7 | 1 |
| Signed-in session with the same company email | +9 | 2 |
| Same exact cleaned name | +8 | 1.5 |
| Same phone / same company email domain | +6 / +5 | 1 |
| Name similarity 0.96 or more / 0.90 or more | +5 / +3 | 1 / 0.5 |
| Same PIN / same district / same contact | +1.5 / +1 / +2 | 0.5 |
| Shared IP address | +2 | 0 |
| Very different names (under 0.70) | -4 | 0 |
| Different PAN | -12 | blocks the merge |

This is the full table from the code. The dossier lists only the main clues and says a shared IP "adds nothing"; in the
code it adds 2 to z but no points, so it can never complete a merge by itself.

## Learned weights

Logistic regression over the same clues, fitted with Newton's method, penalty 0.1. Labels are the answer key plus every
rep tap. Companies are split 70/30, so no company is in both training and testing. The rules still make every real
decision; the learned model is shown in the Scoring Lab and can raise an alert.

Two clues are left out: a PAN conflict (it always blocks) and the IP address. In the synthetic data most companies have
their own address, so a model leans on it far more than real offices would justify.

## Alerts

After each change to the data, `ai/alerts.py` takes the links that hold an account together, drops the doubtful ones, and
raises one alert if the account falls apart. The table of triggers is at the top of that file.

The dossier's first trigger is "a link drops below 0.90 after new data". Every rebuild scores all links again, so a merged
link can never sit below 0.90. The check therefore asks the question behind it: would this link still reach 0.90 without
the shared phone, when the two sides use different mail domains?

- **Split** labels the links between the pieces "different". **Keep** labels them "same". Both are ordinary rep labels.
- On the 600-row set exactly 3 alerts fire, one per planted false merge. On the 3,000-row set none fire.

## Planted cases in `demo600`

| Case | Result |
|---|---|
| Three sister companies on one phone (Meridian Robotics) | wrongly merged, alert |
| Two mobile numbers that moved to a new firm (Coral / Hyderon, Monsoon / Quadrix) | wrongly merged, two alerts |
| One company in three states (Tridentra Automation) | correctly merged through its PAN |
| Hindi and Kannada spellings (Shaktivel Robotics, Kaverina Engineering) | correctly merged through the GSTIN |
| A one-letter typo (Nilgiri / Nilgri Conveyors) | correctly merged; the worked example |

## Motion

Everything that moves is in `frontend/src/fx/`, drawn on canvas with no extra packages. `lib/canvas.js` runs the loop: it
stops when a scene is off screen or the tab is hidden, and paints one still frame when motion is paused or the device asks
for less. `lib/orbit.js` is the 3D camera and the layouts. Wrap a new page title in `PageIntro` to get the same entrance.

Graph keys: arrows turn it, + and − zoom. Ctrl + wheel zooms too, so an ordinary scroll still moves the page.

## For W2

Add your two pages to the `HOW` list and the routes in `frontend/src/App.jsx`, and your router in `backend/app_factory.py`.
Useful parts: `PageIntro`, `Formula`, `SourceTag`, `AccountPicker`, and the `saved()` and `liveOnly()` helpers in `api.js`.

## Saved replies for a broken backend

If a call fails, the page shows `frontend/src/mocks/explain.json` with a "Showing saved demo data" notice. After changing
an endpoint, start the backend on a fresh `demo600` database and run `node scripts/save-demo-replies.mjs` in `frontend/`.

## Priority, hybrid search and merge trace (`backend/rep.py`)

**Who to approach first** (`GET /api/v1/priority`):
`priority = 100 × (0.45 × importance + 0.40 × recency + 0.15 × stage)`.
Importance is the customer's spend percentile among all customers; buyers with no orders use their lead strength
(live tenders, hiring, registered activity) scaled to 0–0.8. Recency is `0.5^(days since last activity / 30)`.
Stage: tendering 1.0, evaluating 0.9, reorder due 0.7, active buyer 0.4, prospect 0.1.
The top 20 are matched first: each one's merge goes through the false-merge rules before anyone else's, and the result
(merge looks right, check the merge, possible false merge) is returned with it. Cached until the data changes.

**Hybrid search** (`GET /api/v1/find`): `score = 0.45 × keyword + 0.25 × meaning + 0.30 × spelling`, one pass, no language model.
Keyword is BM25 over every field of every row (an exact GSTIN, PAN, phone or PIN scores 1.0). Meaning is the best of a
word-order-free name match and a word-by-word fuzzy match on normalised names. Spelling is the cosine between 2,048-dimension
hashed character 3-gram vectors. The index is rebuilt once per change to the data; a search takes about 1–20 ms.

**Merge trace** (`GET /api/v1/account/{id}/merge`): the customer's rows in joining order. The first row is the most reliable
source; each next row is the one with the strongest link (Prim's algorithm on match probability) to the rows already joined,
returned with the clues for and against that link. Activity rows (tenders, job posts, website visits) are listed separately.
