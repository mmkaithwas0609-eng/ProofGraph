# W1/W2 integration report

## Base selection

Integration branch: `w2/mmkai-w1-integration`, based on commit `aaceef6383751dd1bb62da6d6bd71aa5dc3d2692`.

| Version reviewed | Verified contents | Integration decision |
|---|---|---|
| Existing `ProofGraph/website` | The 3,000-row dataset, C02 import workflows, and an established 80-test backend / 83-test frontend baseline. | Selected as the base because it preserves the most complete existing website and import flow. |
| W1 `ProofGraph-W1.zip` | A complete W1 project with W1-owned resolver, claims, explanation, graph, alerts, auth, and live-upload work; it also has 3,000-row data. Its CSV contents differ from the website's. | Used as a source for W1 features, not copied over the base. Existing website `records.csv`, `truth.csv`, and lookup JSON remain unchanged. |
| W2 `W2/proofgraph` | A complete W2 project with retrieval, grounding, Ask, benchmark, and Model Comparison. Its committed dataset has 155 rows and lacks the website's C02 import flow. | Used as a source for W2-owned code and docs, not as the base. Local settings, caches, and the W2 working-copy dataset were not copied. |

The protected `Downloads/proofgraph_final1` backup was not used or modified. The previous `INTEGRATION_REPORT.md` was retained.

## Integration changes

- Added W1 backend routes and features alongside the existing core/import API. The existing app factory implementation is retained; the appended router wrapper registers:

  ```python
  app.include_router(routes_explain.router, prefix="/api/v1", tags=["how it works"])
  app.include_router(routes_alerts.router, prefix="/api/v1", tags=["alerts"])
  app.include_router(routes_live.router, prefix="/api/v1", tags=["live upload"])
  app.include_router(routes_simulate.router, prefix="/api/v1", tags=["simulator"])
  app.include_router(routes_auth.router, prefix="/api/v1", tags=["sign-in"])
  app.include_router(routes_ask.router)
  ```

- Added `frontend/src/IntegratedApp.jsx` to combine W1's shell and routes with W2's `/how/ask` and `/how/models` pages. `frontend/src/main.jsx` now renders that integrated shell; the previous `App.jsx` remains for its existing callers and tests.
- Preserved W2 facts, keyword, vector, retrieval, LLM, grounding, benchmark, Ask, Model Comparison, evaluation fixtures, and tests. Added route-level coverage for both Ask and benchmark endpoints.
- Added only `records_demo600.csv` and `truth_demo600.csv` under `backend/data/`; no existing shared data files were changed.
- Kept the start scripts' `%~dp0`-relative paths, so they continue to resolve `backend` and `frontend` from `website`.
- Added repository-root CI at `.github/workflows/ci.yml`. Updated `README.md` with the Ask/Model Comparison overview and removed outdated test counts.

### Shared-file additions for W1

- `backend/app_factory.py`: appended imports, auth middleware setup, and the six router registrations shown above. The Ask router declares its own `/api/v1/...` paths, so it is included without an extra prefix.
- `frontend/src/api.js`: added the session-token import and an appended API extension for W1 explain, upload, alerts, auth, and simulator calls, plus the W2 `askWithDemoOnApiFailure`, `getModelBenchmarks`, and `startModelBenchmark` helpers. Existing API implementation lines were retained.
- `backend/data/*`: added `records_demo600.csv` and `truth_demo600.csv`; existing data files were not replaced or edited.

## Claims contract

`claims.build_claims(account)` returns aggregated claims (`fact`, `value`, `state`, `confidence`, `last_seen_days`, `origins`, `pii`, `sources`), rather than one W2 row per claim source. Its nested source entries have `record_id`, `type`, `days_ago`, `reliability`, and `freshness`. The current W1 output still lacks a stable per-row `claim_id`, per-row account identity, preserved `observed_at`, explicit `city`, and source-level `pin`.

The exact field-by-field mapping and requested W1 adapter contract are in [docs/claims_contract.md](./docs/claims_contract.md). W2 remains connected to its synthetic `claims_stub.get_claims()` provider; no missing W1 values were fabricated. Consequently, the current Ask page exercises W2 behavior on stub claims, not production W1 claim rows.

## Verification

| Check | Result |
|---|---|
| Backend baseline before integration | 80 passed |
| Frontend baseline before integration | 83 passed; required Node 26's localStorage file option in this environment |
| Merged backend | 174 passed, 1 skipped, 1 Starlette/httpx deprecation warning |
| Merged frontend | 124 passed (single worker with Node 26 localStorage file option) |
| Backend Ruff | Passed |
| Frontend ESLint | Passed |
| W2 Ask/Model Compare Prettier check | Passed |
| Frontend production build | Passed after the final frontend changes |

The one skipped backend test is the marked live Ollama vector integration test: the local tags endpoint responds, but `nomic-embed-text` is not installed. No real model accuracy or latency benchmark was run.

## Remaining work / limitations

1. W1 needs to provide the `get_claims()` adapter described in [docs/claims_contract.md](./docs/claims_contract.md). After that, W2 can switch its provider import in `backend/ai/facts.py`.
2. No machine benchmark JSON files were present in either the integrated project or the W2 source project. Therefore Model Comparison currently shows its empty-state message until each laptop runs and saves a benchmark. No cross-laptop results were invented.
3. The full `npm run lint` script still reports Prettier differences across 24 existing/merged frontend files. ESLint passes, and CI runs ESLint rather than applying a broad formatting rewrite to shared and pre-existing files.
4. CI was added but has not yet run on GitHub; local tests, lint, and build are the verification evidence for this integration.
