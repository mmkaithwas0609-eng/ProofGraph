# Integration report (M4, Day 4)

## Update: 3,000-record dataset (seed 10, 20 cities)

| Check | Result |
|---|---|
| Records / customer companies / cities | 3,000 / 406 (+ leads) / 20 in 10 states |
| Match rate / false-merge rate | **99.7% / 0.0%** (3,487 correct, 0 wrong, 11 missed of 3,498 true pairs) |
| Naive key-matching | 100.0% / **99.0%** false merges |
| Backend tests | 55 passed (M1 15, M2 27, M4 13); frontend 80 passed |
| Speed | first start ~15 s, restart ~4 s, a review tap or erase ~4 s, every read under 40 ms |

Changes made for this (by M4, on request; **M1 and M2 please review**):

- `generator.py` (M1): 20 cities with their own real PIN codes (35 PINs), so `district` now matches the PIN
  (fixes M1-2); 100 name prefixes and unique names while possible (fixes M1-5); one distinct IP per company for
  thousands of companies (the old scheme repeated after 254); GST records carry the clean legal name (fixes M1-4);
  new `--records N` option for an exact record count. `INDIAN_STATES` is kept, built from the cities, so old tests run.
- `data/pin_district.json` (M2): all 35 city PINs added with the same district names.
- M4 speed-ups in `db.py`: match and false-merge rates are counted per group instead of per pair (identical
  numbers to M1's `evaluate()`, checked on 3 datasets); the naive baseline is scored once per dataset and saved
  in SQLite; the review queue reuses the accounts already resolved (identical output to M2's `review_queue()`).
  After a privacy erase the naive baseline is not re-scored until the next dataset.

---

Result (original seed-7 check): **the full flow works end to end** (search → brief → territory → accuracy → review → privacy → leads → roadmap)
on the live backend with M1's seed-7 dataset. No page errors; every API call returned 200.

| Check | Result |
|---|---|
| Backend tests | 53 passed (M1 15, M2 27, M4 11) |
| Frontend tests | 80 passed (M3); production build OK |
| Match rate / false-merge rate (seed 7, shipped data) | **99.0% / 0.0%** (494 correct, 0 wrong, 5 missed of 499 true pairs) |
| Naive key-matching (same data) | 100.0% / **95.2%** false merges |
| Full rebuild (resolve + claims + metrics) | 1.6 s; every API answer under 40 ms |
| GSTINs passing M2's `gst_check()` | 403 of 403 |

## Checked against each member's "Done when"

| Member | Item | Status |
|---|---|---|
| M1 | `generator.py --seed 7` writes 300–500 records | Done (441) |
| M1 | Every GSTIN passes `gst_check()` | Done |
| M1 | `metrics.py` repeatable on the same seed | Done |
| M1 | Slides + backup video | Not in the zip; still to do |
| M2 | Match ≥ 95% and false merges ≤ 1% on seed 7 | Done (99.0% / 0.0%) |
| M2 | Turning off PAN linking or normalisation visibly lowers the match rate | **Not visible on the shipped data** (see M1-1). Visible at noise 0.5: normalisation off drops 98.7% → 96.9% |
| M2 | Sister companies with different PANs never merge | Done (0 wrong merges) |
| M2 | 500 records resolve in under 3 s | Done (0.4 s for resolve) |
| M3 | All screens, mocks switch, 390 px layout, loading/empty states | Done |
| M4 | Every endpoint returns its section 6 shape; 404 for unknown account; CORS for :5173 | Done |

## What M4 added to make the parts fit

- `db.py` adapter: M1 columns → M2 fields (`record_type`→`type`, `job_post`→`job`, `company_name`→`name`,
  `ip_address`→`ip`, `interaction_date`→`days_ago`, `source_id`→`origin_id`, `product`→`items`;
  a session with a company email counts as logged in).
- `data/product_aliases.json`: M1 part names → M2 `builds.json` names (e.g. `ESC`→`ESCs`). Without it the build gap was empty for most accounts.
- `data/prices.json`: synthetic unit prices, because `records.csv` has no order value.
- Brief claims for **Bought, Browsing now, Tender, Hiring** (M2's `build_claims()` returns identity facts only), using M2's own `_claim()` so the confidence formula is identical.
- Display name: the GST registry spelling is preferred over a typo on an order.
- Frontend: `frontend/.env.development` turns the live backend on for `npm run dev`. M3's `api.js` is unchanged, so M3's tests still run on demo data.

## Changes M4 made to other members' files (please review)

- `backend/data/pin_district.json` (M2): **added 13 PINs that M1 uses but the table lacked**
  (110006, 110017, 201301, 208001, 422001, 440001, 506001, 560001, 570001, 575001, 590001, 625001, 641001).
  Before this, PIN 570001 (Mysuru) was matched by the one-wrong-digit rule to 500001 and shown as Hyderabad.

No code file owned by M1, M2 or M3 was edited.

## Fixes still needed (by owner)

**M1 — generator**

1. Records are too clean, so accuracy is a suspicious 100% at the default noise and feature toggles change nothing.
   Every record type copies the company's GSTIN, phone and company email. Per the plan:
   Gmail enquiries should usually have no GSTIN and sometimes another phone; tenders and job posts should carry
   only name + city/PIN; about two thirds of sessions should be anonymous (no email). Then use noise 0.35 as the default.
2. `district` is the company's district, not the PIN's district (e.g. PIN 560058 tagged Mangaluru). Derive it from the PIN.
3. Use M2's part names from `builds.json` so `product_aliases.json` can be deleted; add an order value column so `prices.json` can go.
4. GST records get name typos too; a registry record should carry the clean legal name.
5. Different companies can get identical legal names (18 prefixes × 7 industries); make names unique or accept it as a feature.
6. No contact-person names, so the "same contact person" rule never fires. Add a contact name to orders and enquiries.

**M2 — engine**

1. `normalise_name()` does not drop `Limited` on its own or the `P` of `P Ltd`, so these never count as an exact name.
2. Two records with the **same GSTIN** but a typo'd name earn only 1.5 points and stay apart; these are all 5 misses on seed 7.
   Suggest: same GSTIN = 2 points (one GSTIN is one registration).
3. At noise 0.8 the false-merge rate rises to about 5%; check sister companies whose records lost their GSTIN.
4. `_legal_name()` picks the first record with a GSTIN by id, which can be a typo; prefer the GST record.
5. M4 uses `resolver._prob`, `resolver._label_between`, `claims._claim` and `claims._meta`. Please make these public (drop the underscore) and keep them stable.

**M3 — frontend**

1. Noise range: backend accepts 0–1 but clamps to 0.8 (M1's limit). Consider capping the form at 0.8.
2. Day 4 item is done through `.env.development`; no change needed in `api.js`.
