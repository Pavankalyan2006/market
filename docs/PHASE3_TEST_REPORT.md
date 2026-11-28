# Phase 3 test report (28 Nov 2026)

## Automated: `backend/tests` (22 tests, all passing)
| Area | Tests | What they prove |
|---|---|---|
| Security | health shows no secrets; device-token auth on all AI routes; log redaction (Google keys, bearer tokens, Authorization headers) | Keys never leak; unauthenticated calls are refused |
| Gemini provider | missing key → 503 setup error (no fake answer); budget enforcement; Dec-1 price switch; **overload fallback** (503 → fallback model, served model reported) | Cost and outage handling |
| Tool calling | unpermitted tool never runs, even when the model requests it; tool errors are surfaced, not hidden; automatic function calling disabled | The model can't exceed its permissions |
| Structured output | invalid JSON or schema is rejected | Validated outputs only |
| Numerics | indicator values on known series; technicals and risk on synthetic data (volatility within 15% of the true value; correlation of independent series below 0.2) | Deterministic calculations |
| Forecasting | **no spurious skill on a random walk** (leakage guard); baseline band coverage of 0.7–0.9; minimum history; all 7 horizons with version and fingerprint; direction needs Brier calibration | Validation integrity |
| Auditor | invalid citations and disagreements flagged; "insufficient evidence" statements exempt | Citation checking |
| Signal engine | thin evidence → "Insufficient evidence"; critical objection → "Caution" | Deterministic labelling |
| Graph | one agent fails → the other 10 still complete, the report is saved, and data errors are recorded | Failure isolation |

`npx tsc --noEmit` on the mobile app: clean.

## Live (real Gemini, real market data)
| Check | Result |
|---|---|
| Gemini models validated against the live list | 6/6 configured models available |
| Tool-calling chat (TCS) | 5 tool calls; answer cited price_time, sources and delayed-data labels |
| Research pipeline, run 1 | 9/9 specialists and adversarial OK; final failed on my own 10-req/min limiter → fixed (queueing, 30 rpm) |
| Adversarial agent | **Caught a real bug:** day change of +24% came from `chartPreviousClose` (the 5-year range start) → fixed |
| Research pipeline, run 2 (`/v1/research/run`) | 11/11 agents OK; audit passed (60 citations, 0 invalid, 0 uncited); final report with cited bull/bear points and disagreements; 223 s (Gemini 503 overload → fallbacks used) |
| Android phone (USB, `adb reverse`) | Agent Center loads the saved run: signal, score breakdown, levels, report, per-agent stances. Device-token auth verified (401 → re-link → 200). |

## Not tested yet
Financial RAG (not built), opportunity scanner on the backend (on-device scanner only), event calendar beyond the provider's results date, load and performance, mobile UI automation.
