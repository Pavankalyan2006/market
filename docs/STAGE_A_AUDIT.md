# Stage A: repository and architecture audit (28 Nov 2026)

## What exists and works (verified)
| Component | Evidence |
|---|---|
| Expo SDK 58 / RN 0.88 app, 15 screens (Expo Router) | `tsc --noEmit` clean; installed on the phone (DIPZTSX8JVQ8QGL7); Home and Markets loaded real data on the device |
| On-device agents (technical, fundamental, news, risk, ML, signal, chief, market, opportunity) | Live smoke test on RELIANCE/TCS: outputs plausible; ML correctly falls back when it has no out-of-sample skill |
| Backtester (5 strategies, next-open fills, costs, slippage) | Ran on INFY 5Y |
| Alerts (dedupe/cooldown/quiet hours, background task) | Code-reviewed; **not yet verified firing on the device** |
| Android build pipeline | Debug APK with bundled JS; builds from `C:\m` with SDK CMake 3.31.6 |

## Gaps found
| Gap | Severity | Plan |
|---|---|---|
| AI ran on-device with a provider key in the phone's keystore | High (key on the device) | **Fixed in Stage B**: backend + Gemini; the app holds only a device token |
| No backend / database at all (no Postgres, Redis or queues) | High for public scale | Stages F, M, P. Docker isn't installed. |
| Data source is unofficial Yahoo (not licensed) | High for public release | Licensed vendor decision (yours) |
| Fundamentals often rate-limited; no ROCE, FII/DII split or shareholding history | Medium | Licensed fundamentals and filings source (stockinsights.ai API?) |
| ML is a logistic model and empirical ranges only | Medium | Stage H: server-side models, registry, calibration, drift |
| No automated mobile tests; backend tests started (10) | Medium | Stage O |
| No Git repository for the project | Medium | **The project is still in this session's temporary folder.** Needs a permanent folder before Git commits. |
| Windows long paths still off for build processes | Low | Workarounds in place; a reboot after enabling may fix it |
| Release (signed) build not done | Low | Stage Q, after signing review |

## Anthropic references found (before Stage B)
`mobile/package.json` (`@anthropic-ai/sdk`), `mobile/src/ai/llm.ts`, `src/app/settings.tsx`, `src/app/(tabs)/advisor.tsx`, `src/app/_layout.tsx`, `src/app/stock/[symbol].tsx`, plus docs. After Stage B, none remain in the mobile runtime. No backend existed, and there were no deployment configs.
