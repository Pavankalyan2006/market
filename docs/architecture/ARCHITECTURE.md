# MarketMind AI — Architecture

## 1. The decision everything else depends on

| | **Personal mode (built now)** | **Public product (later)** |
|---|---|---|
| Users | You, on your own phone | Anyone who installs it |
| Market data | Free unofficial source, clearly labelled delayed. Personal use only. | Licensed NSE/BSE feed via an authorised vendor (budget: lakhs/year incl. exchange fees) |
| Buy/sell signals | Research signals for yourself | Needs **SEBI Research Analyst registration** (and IA registration for personalised advice) |
| Backend | None: everything runs on the phone | FastAPI + Postgres/Timescale + Redis on AWS |
| AI | Your own Anthropic key, stored in the phone keystore | Platform key in AWS Secrets Manager, per-user quotas |
| Cost | ~₹0 + your Anthropic usage | AWS + data licence + compliance |

The app is built so that moving from left to right means **swapping adapters**, not rewriting:
- `src/data/types.ts → MarketDataProvider` is the only interface the app uses for data. Add a licensed vendor adapter and switch providers.
- `src/ai/llm.ts → LLMProvider` is the only interface for LLMs (Claude implemented; OpenAI and Gemini plug in the same way).
- Agents are pure functions over data (`src/agents/*`), so they can move server-side unchanged (TypeScript), or be ported to Python behind the same output schemas.

## 2. Personal mode (current build)

```
┌───────────────────────── Android phone ─────────────────────────┐
│  Expo Router screens (Home · Markets · AI Insights · Portfolio · │
│  AI Advisor · Stock · Compare · Backtest · Alerts · Scanner …)  │
│        │ TanStack Query (caching, refresh)   Zustand + AsyncStorage (watchlists, portfolio, alerts, logs)
│        ▼                                                         │
│  Chief Market Intelligence agent  ──►  runAgent() isolation      │
│    ├ Technical  ├ Fundamental  ├ News  ├ Risk  ├ ML Prediction   │
│    └ Signal (combines; no-trade when evidence is thin/conflicting)│
│  Market Sentiment · Opportunity Discovery · Portfolio · Advisor  │
│        │                                   │                     │
│  MarketDataProvider (Yahoo adapter)   LLMProvider (Claude, tools)│
│  Background task (WorkManager ≥15 min) → Alert engine → local notifications │
└──────────────────────────────────────────────────────────────────┘
```

### ML prediction (src/ml/model.ts)
- Features: returns (1/5/20d), RSI, MACD histogram, distance to 20/50-day averages, Bollinger %B, ATR %, volume ratio, ADX.
- Model: L2-regularised logistic regression, one per short horizon (1, 3, 5, 21 sessions).
- Validation: expanding-window walk-forward with a **purge gap equal to the horizon**, so no training label overlaps the test window.
- Baselines: majority class and 20-day momentum. **If the model doesn't beat both by more than 2 points out-of-sample, it is not used.** The historical base rate is shown instead, with the reason.
- Ranges: empirical 10/50/90 percentiles of past h-day returns, rescaled by current versus long-run volatility, with shrunk drift.
- Every prediction is logged on-device and later resolved against the actual close (`Prediction history`).
- Tree models, LSTM and TFT are deliberately not run on-device. They belong in the server-side `ml/` pipeline (Phase H), where they will be compared against these baselines.

### Signal rules (src/agents/signal.ts)
- Weighted groups: Technical 40%, Fundamental 25%, ML 20% (only when skilful), News 15%, plus a small market-backdrop tilt.
- **Never from one indicator:** at least two groups must agree, otherwise the result is *No trade*.
- Potential Buy also requires risk/reward ≥ 1.2. Levels come from ATR, support/resistance clusters and ML ranges.
- Output: type, price, entry zone, target range, stop/invalidation, R:R, holding period, confidence, evidence for and against, expiry, data timestamp.

### Alerts (src/alerts)
- Stable key per condition. A notification fires **only when the condition's state changes**.
- Per-key cooldown, expiry, priority, and quiet hours (saved to the inbox silently; stop-loss alerts still notify).
- Background: `expo-background-task` (Android WorkManager, minimum 15 min, runs only with network and enough battery).

## 3. Public product (proposed; not built)

```
mobile (this app) ──HTTPS/WSS──► CloudFront + WAF ──► ALB ──► ECS Fargate: api (FastAPI)
                                                           ├─► ECS Fargate: workers (Celery) ← EventBridge schedules (pre-open, intraday, post-close, weekend)
                                                           ├─► RDS PostgreSQL + TimescaleDB (prices, fundamentals, signals, predictions, users)
                                                           ├─► ElastiCache Redis (cache, rate limits, Celery broker)
                                                           ├─► S3 (reports, archives, model registry)
                                                           └─► Secrets Manager / KMS (vendor keys, LLM keys)
Push: Expo Push → FCM/APNs   ·   Email: SES   ·   Optional Telegram bot
```

### Indicative monthly AWS cost (ap-south-1). Estimates only; verify in the AWS Pricing Calculator before approval.

| Item | Dev / staging | Production (small) |
|---|---|---|
| ECS Fargate (api + worker) | 2 × 0.5 vCPU/1 GB ≈ $30 | 4 × 1 vCPU/2 GB ≈ $120 |
| RDS PostgreSQL | db.t4g.micro single-AZ ≈ $18 | db.t4g.medium Multi-AZ ≈ $140 |
| ElastiCache Redis | t4g.micro ≈ $12 | t4g.small ×2 ≈ $50 |
| ALB | ≈ $20 | ≈ $25 |
| NAT gateway | 1 ≈ $35 (or VPC endpoints) | 2 ≈ $75 |
| S3, CloudWatch, Secrets, WAF | ≈ $15 | ≈ $45 |
| **Total** | **≈ $130/month** | **≈ $450/month** |

Not included: licensed market data (largest cost), LLM usage, and Apple developer fee.

**Nothing will be provisioned without your explicit approval of this estimate.**
