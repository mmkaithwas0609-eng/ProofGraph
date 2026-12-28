# W2 claims contract for W1

W2 needs one row per claim/evidence source with exactly these fields. Dates
must be ISO-8601 calendar dates (`YYYY-MM-DD`); `age_days` is a non-negative
number; `confidence` is in `[0, 1]`; `state` is one of `Confirmed`, `Probable`,
`Unknown`, or `Stale`.

| Required field | Present in current W1 output? | Current source / W1 action |
|---|---|---|
| `claim_id` | No | Add a stable unique ID per claim row. |
| `account_id` | Yes, at account level only | `resolver.resolve()` assigns `account_id`; include it on each claim row. |
| `account_name` | Yes, under another name and at account level only | The account uses `legal_name`; expose it as `account_name` on each claim row. |
| `claim_type` | Yes, under another name | `claims.build_claims()` emits `fact`; expose the same value as `claim_type`. |
| `value` | Yes | `claims.build_claims()` emits the claim value. |
| `source_type` | Yes, nested and under current internal type names | `sources[].type` has the evidence type. Emit one row per source and map `session` to `web_session`, `job` to `job_post`; keep `gst`, `order`, `udyam`, `tender`, and `enquiry`. |
| `observed_at` | Partly | Raw CSV has `interaction_date`, but `db.adapt()` currently discards it and claims expose only age. Preserve/export the source date as `observed_at`. |
| `age_days` | Yes, under another name | Adapted records use `days_ago`; aggregate claims use `last_seen_days`, and claim sources use `days_ago`. Expose the corresponding source age as `age_days`. |
| `confidence` | Yes | `claims.build_claims()` computes it from independent origins and freshness. Preserve the rules-derived value. |
| `state` | Yes | `claims.build_claims()` returns `Confirmed`, `Probable`, `Unknown`, or `Stale`. Preserve the rules-derived state. |
| `city` | No | Current record rows have `district` and `state`, not `city`. Add/populate `city` explicitly; do not silently relabel district as city. |
| `pin` | Yes, in adapted records only | `db.adapt()` retains `pin`, but claim source rows omit it. Include the relevant source PIN on each claim row. |

## Existing implementation details

- `resolver.resolve(records, labels)` returns account dictionaries containing
  `account_id`, `legal_name`, `record_ids`, `records`, and `signals`.
- `claims.build_claims(account)` returns aggregated facts with keys
  `fact`, `value`, `state`, `confidence`, `last_seen_days`, `origins`, `pii`,
  and `sources`. Each source has `record_id`, `type`, `days_ago`,
  `reliability`, and `freshness`.
- Thus the exact W2 row shape is **not** currently returned. In particular,
  preserve source-level provenance when flattening aggregated claims: a claim
  supported by multiple sources should produce a row for each support source,
  rather than dropping or combining source dates and types.
- The raw source date is `interaction_date` in `backend/data/records.csv`.
  The adapter maps `job_post` to `job` and leaves `session` as `session`.

## Message to W1

Please add a claim-row adapter that returns exactly:

```text
claim_id, account_id, account_name, claim_type, value, source_type,
observed_at, age_days, confidence, state, city, pin
```

Use the mappings and status notes above. Preserve `interaction_date` through
adaptation so `observed_at` is available. Populate `city` separately from
`district`, preserve source-level provenance, and add the three per-row
identity fields (`claim_id`, `account_id`, `account_name`). Please expose the
adapter as `get_claims()` with no required arguments and this same row shape so
W2 can switch its provider import in `backend/ai/facts.py` with one line.
