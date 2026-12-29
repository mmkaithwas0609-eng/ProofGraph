# W2 claims contract and active adapter

W2 consumes one row per supported claim source, with exactly these fields.
Dates use ISO `YYYY-MM-DD`; `age_days` is non-negative; `confidence` is in
`[0, 1]`; `state` is `Confirmed`, `Probable`, `Unknown`, or `Stale`.

| Required field | Existing evidence | Adapter behavior / W1 action |
|---|---|---|
| `claim_id` | No W1 field | W2 creates a stable source-row ID from account, claim type, value, source type, date, and record ID. No W1 change is needed. |
| `account_id` | Yes, on resolved accounts | Copied onto each row from the resolved account. |
| `account_name` | Yes, as account `legal_name` | Copied onto each row as `account_name`. |
| `claim_type` | Yes, as `claims.build_claims()`'s `fact` | Mapped to `claim_type`; product evidence is sourced from `order`, `enquiry`, `tender`, session, and job rows. |
| `value` | Yes, in scored claims and raw product rows | Preserved from the scored claim or source row. |
| `source_type` | Yes, nested in `sources[].type` or on raw records | Flattened per source; `session` becomes `web_session` and `job` becomes `job_post`. |
| `observed_at` | Yes, as raw `interaction_date` | Read from the active Store's raw rows; it is not guessed from age. |
| `age_days` | Yes, as source `days_ago` | Preserved from the source record. |
| `confidence` | Yes for W1 claims | Preserved from W1 rule scoring. Product claims are scored with W1's existing confidence rule over their supporting source records. |
| `state` | Yes for W1 claims | Preserved from W1's rule-derived state and cap. |
| `city` | Not a raw column; rows have `district` and `pin` | Mapped from the explicit `generator.CITIES` district/PIN lookup. Unknown locations stay empty; district is never relabeled as city. |
| `pin` | Yes on raw/adapted records | Preserved from the source row. |

## Current implementation

`backend/ai/claims.py` implements `get_claims(store=None)`. The Ask API passes
its currently loaded `Store`, so uploaded rows are visible immediately. CLI
evaluation and benchmark calls with no argument open the configured persisted
dataset. Production facts no longer import or fall back to `claims_stub.py`;
the stub remains available for isolated tests only.

W1's `claims.build_claims(account)` supplies identity evidence and its
confidence/state decisions. It does not emit product claims, so the adapter
also converts source-level product fields into claim rows and scores those
rows through W1's existing confidence/state functions. Each row keeps its
source date, type, PIN, and mapped city. The adapter rejects invalid dates,
confidence, state, or dangling source references rather than substituting
defaults.

For the same account/claim/value/source/date appearing on multiple source
records, W2 fact IDs intentionally follow the specified five-field SHA-1
formula. The fact builder consolidates that identical ID and keeps every
distinct source location in its text; it raises if the shared ID has
conflicting confidence/state data.

## W1 follow-up

No W1 changes are required for demo600 or for the sample uploads covered by
the current district/PIN map. If future sources use locations absent from that
map, W1 should expose an authoritative city or extend the mapping. W2 leaves
those cities blank until such evidence exists.
