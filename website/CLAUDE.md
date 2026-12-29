# W2 working rules

## Evidence is authoritative

AI proposes; evidence decides. Vector search and the LLM may find and phrase
facts that the rules have already scored. They must never create a fact, change
a fact's state or confidence, or decide that two accounts/records should merge.
Entity merges remain the resolver's rule-based and human-reviewed decision.

## File ownership

W2 owns:

- `backend/ai/{facts,keyword,vectors,retrieve,llm,grounding,benchmark}.py`
- `backend/api/routes_ask.py`
- `backend/eval/` (including `questions.json` and `benchmark_results/`)
- `frontend/src/explain/Ask.jsx`
- `frontend/src/explain/ModelCompare.jsx`

Do not edit W1's resolver, claims, graph, segments, alerts, or explanation
implementation, including `backend/resolver.py`, `backend/claims.py`,
`backend/api/routes_explain.py`, `backend/api/routes_alerts.py`, or other
explanation pages. Add new W2 code alongside those files instead.

Shared files are append-only: `frontend/src/api.js`, `backend/data/*`, and the
application's router file may only receive added lines; never alter existing
lines. Tell W1 exactly which lines or registrations were added to any shared
file.

## Stack, privacy, and configuration

- Backend: FastAPI. Frontend: React with Vite.
- Call local Ollama over HTTP with `httpx`; do not use paid APIs.
- No customer data may leave the machine. Keep inference local.
- New backend dependencies are limited to `rank-bm25` and `numpy`. `rapidfuzz`
  is already installed and declared in the backend requirements.
- Read local settings from `backend/.env` (do not commit secrets):
  - `OLLAMA_URL`, default `http://localhost:11434`
  - `DEFAULT_VECTOR_MODEL`, default `nomic-embed-text`
  - `DEFAULT_LLM`, default `qwen2.5:3b`
  - `MACHINE_NAME`
  - `DEMO_MACHINE`

## API and page behavior

- New endpoints live under `/api/v1`.
- Every page has a one-line, plain-English explanation and a **Show the
  formula** toggle. Reuse `frontend/src/components/Formula.jsx` if W1 adds it;
  no Formula component is present in the current checkout.
- Keep any existing API response and behavior unchanged unless it is in a W2
  owned file or has been added under the append-only shared-file rule.

## Git and verification

- Work on a branch named `w2/<member>-<task>`; never push to `main`.
- Run backend and frontend tests before every commit. From the respective
  folders, use `pytest` and `npm test`.
- Repository CI is configured at `../.github/workflows/ci.yml`. Keep running
  the local backend and frontend tests before each commit as well.
