# Final integration report (29 December 2026)

Branch `final/real-data-integration`, built on `w2/mmkai-w1-integration` plus the uncommitted answer-quality work found in the project.

## W1's zips
- `ProofGraph-W1-motion-only.zip` is fully contained in `ProofGraph-W1.zip`, so only the full zip was needed.
- Almost everything was already merged. Added now: W1's sample-file generator and W1's current screen tests.
- `IntegratedApp.jsx` and an unused old `App.jsx` existed side by side. There is one `App.jsx` now, and the tests check the app that really runs.

## Problems found and fixed
| Problem | Fix |
|---|---|
| Ask and Model comparison had lost all their styling | Restored from W2's project (`src/explain/ask.css`) |
| `Ask.jsx` imported a file from outside `frontend`, which can break a hosted build | The file now lives in `src/mocks/ask.json` |
| Refreshing a page such as `/dashboard` would give 404 on Vercel | Rewrite rule in `vercel.json` |
| The backend refused to start on Vercel without a PostgreSQL database | It uses a temporary SQLite file there |
| "Direct from records" facts were dropped before reaching the Ask page | Passed through in `api.js` |
| Ask said "I can't answer this" when only the model was offline | It now says no model is running and shows the closest records |
| Real Bengaluru PINs such as 560066 were "corrected" to Tumkur | Real PINs are recognised first; 560044 and 560063 were also listed wrongly |
| 8 bids did not reach their buyer, because every word in its name was too common to index | Equal full names are now always compared |
| One backend test failed depending on test order | The API tests now clean up their settings |

## New
- `build_real.py`, `data/records_real.csv`: real records. `datasets.py`: the switch and the fallback. `tests/test_real_data.py`, `tests/dataset.test.jsx`.
- An alert, "Same name, two kinds of company": an LLP and a Limited company with one name are separate legal entities. 4 real cases.
- Real tenders and registered activities appear in briefs, leads and Ask, each with a link to its public source.

## Checks
| Check | Result |
|---|---|
| Backend tests | 202 passed, 1 skipped (needs Ollama) |
| Frontend tests | 130 passed |
| Ruff, ESLint, production build | Passed |
| 22 pages on real data in Chrome | All opened, 0 console errors |
| Real file removed | Site runs on synthetic data and says why |
| Backend switched off | Pages show their saved synthetic copy and say so |
| Read-only folder with Vercel's settings | Health, Ask, upload and sign-up all worked |
| A real Vercel deployment | NOT TESTED: no access to the account |
| Ask with Ollama on real data | NOT TESTED: no models in the build environment |

## Known limits
- Answer quality was last measured on synthetic data: 19 of 30 on the tuned questions and 4 of 15 on the unseen ones. Targets are not met.
- Udyam data covers Bengaluru Urban only. GeM shortens long item names with "...", and the bids are from 29 December 2026.
- Model comparison is empty until the benchmark runs on each laptop.
