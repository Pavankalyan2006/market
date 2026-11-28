# AI usage and costs

## Controls (backend/.env)
| Setting | Default | Effect |
|---|---|---|
| `MM_AI_DAILY_BUDGET_USD` | 1.00 | When the estimated spend for the current UTC day reaches this, AI calls return `429 ai_budget_exceeded` |
| `MM_AI_REQUESTS_PER_MINUTE` | 10 | Per-server sliding-window limit (Gemini's own limits are per project and shown in AI Studio) |
| `MM_AI_MAX_TOOL_STEPS` | 8 | Maximum number of model ↔ tool round trips per question |

Every call is recorded in `backend/data/ai_usage.jsonl`: timestamp, request ID, model, role, input/output/thinking tokens, estimated cost and whether it succeeded. `GET /v1/ai/usage` returns today's totals, and the app shows them in Settings.

## Typical costs (estimates at Standard-tier prices; the Free tier costs $0 within its limits)
| Action | Calls | Approx. tokens | gemini-4-hydrogen |
|---|---|---|---|
| Chat question with 2–3 tool calls | 3–4 | ~6k in / 1k out | ≈ $0.017 |
| Research note (gather + structured pass) | 4–5 | ~10k in / 2k out | ≈ $0.03 |
| 50 questions a day | — | — | ≈ $0.85/day |

Thinking tokens are billed as output and are included in the estimates.

## Rate limits (official)
Limits are measured in RPM, TPM and RPD, **per project, not per key**, and RPD resets at midnight Pacific time. There's also a spend cap over a rolling 10 minutes: Tier 1 $10, Tier 2/3 $200. The per-model numbers are shown in AI Studio, not in the docs. Source: https://aistudio.google.com/docs/rate-limits
