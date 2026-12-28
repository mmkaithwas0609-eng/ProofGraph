# Contributing to ProofGraph

Team MARSZ works in 2-hour blocks. Every block ends with one pull request per member,
green CI, and a tag (`c01`, `c02`, ...).

## Who owns what

| Role | Owns |
| --- | --- |
| M1 - Data and AI features | `backend/generator.py`, `backend/metrics.py`, `backend/ai/names.py`, `backend/ai/recommend.py`, `backend/eval/` |
| M2 - Matching and ML | `backend/resolver.py`, `backend/claims.py`, `backend/ai/features.py`, `backend/ai/matcher.py`, `backend/ai/grounding.py` |
| M3 - Frontend and app | `frontend/src/`, `frontend/public/`, `frontend/tests/` |
| M4 - Backend, DevOps, integration | `backend/main.py`, `backend/db.py`, `backend/api/`, `backend/importers/`, `backend/ai/llm.py`, `.github/`, `docker/`, `docs/` |

Shared files (`README.md`, `CHANGELOG.md`, `frontend/src/api.js`, `backend/schemas.py`):
pull `main` first and keep the change small.

## Workflow (PowerShell)

```powershell
git checkout main
git pull
git checkout -b c03/m4-model-endpoints
# work, then:
git add .
git commit -m "feat(api): model train and status endpoints"
git push -u origin c03/m4-model-endpoints
```

Open a pull request on GitHub, ask one teammate to review, merge when CI is green.
Merge order inside a block: M4, M2, M1, M3.

## Branch names

`c<block>/m<member>-<short-task>`, for example `c05/m1-transliteration`.

## Commit messages

`<type>(<area>): <what changed>`, where type is one of
`feat`, `fix`, `test`, `docs`, `ci`, `perf`, `build`, `chore`.

## Before you open a pull request

```powershell
cd backend
python -m ruff check .
python -m pytest -q
cd ..\frontend
npm test
npm run build
```

## Never commit

`.env` files, API keys, `backend/data/proofgraph.db`, `backend/data/models/`, `node_modules/`, `dist/`.
