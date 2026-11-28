# MarketMind AI — Environment Discovery & Integration Inventory

*Inspected: 28 Nov 2026 (IST). All checks were read-only. No credentials are recorded in this file.*

## 0. The finding that shapes everything

The MCP connectors and skills listed below are available **to Claude while you are working with it**. A deployed MarketMind backend (FastAPI on AWS) **cannot call them**. They run on Claude's side and use your personal connector sign-ins.

That means they are useful for:
- research, prototyping and validating data while we build;
- cross-checking our own data pipeline (a "second opinion" on prices and fundamentals).

The production app needs **its own API contracts and keys** with licensed data vendors. Section 5 compares those vendors. If we treat a working connector here as a production data source, the app will break the moment it is deployed.

---

## 1. Local development toolchain

| Tool | Status | Notes |
|---|---|---|
| Node.js 22.22 / npm 10.4 | ✅ Operational | Good for Expo SDK and AWS CDK |
| Python 3.12 / pip | ✅ Operational | FastAPI, ML stack |
| Java 21 + Android SDK (platforms 34–37, build-tools 34–36.1) | ✅ Operational | Native Android builds verified in this session |
| adb + USB phone (Android, 1080×2400) | ✅ Operational | Debug app installed and run successfully today |
| Gradle 9.2.1 (cached), AGP 9.0.0 (cached) | ✅ Operational | |
| Git 2.52 | ✅ Operational | |
| GitHub CLI 2.86 | ✅ Authenticated | Scopes: repo, workflow, gist, read:org. No repo created yet (needs your OK). |
| AWS CDK CLI 2.1149 | ✅ Installed | |
| AWS CLI / credentials | ⚠️ No `~/.aws/config`, no profiles | |
| Expo CLI / EAS CLI | ⏳ Requires installation (`npx expo` works on demand; EAS needs an Expo account) | |
| Docker | ❌ Not installed | Needed for local Postgres/Timescale/Redis and container builds |
| PostgreSQL / Redis | ❌ Not installed locally | Use Docker, or a cloud dev DB |

## 2. AWS

| Item | Status |
|---|---|
| AWS MCP server (`run_script`) | ⚠️ **Available but not authenticated** (the connector returned "requires authentication") |
| AWS-Core / Serverless / Amplify / DSQL / CloudWatch / IaC / Pricing MCP plugins | ❌ Failed to connect (timeouts) |
| Local AWS CLI profiles | ❌ None |
| Existing AWS resources | **Unknown.** They can't be inspected until a connection is authorized. Nothing will be created or changed without your approval. |

## 3. Market data & research connectors (tested live today)

Test target: Reliance Industries.

| Connector | Indian coverage | Result | Classification |
|---|---|---|---|
| **NSE bhavcopy mirror / AMFI / backtests** (`list_indices`, `get_equity_history`, AMFI, strategy backtests) | ✅ NSE equities (raw EOD OHLCV by symbol+series), 2M+ index rows since 1990 (NIFTY 50 etc.), mutual-fund NAV/AUM | RELIANCE EQ OHLCV through 26 Nov 2026. The 27 Nov session was **missing**, so it's 1 day stale. Its own metadata says freshness is "not independently verified". | Available and operational |
| **stockinsights.ai** (filings, financial statements, shareholding, announcements, results calendar) | ✅ Indian listed companies | Resolved RELIANCE and TCS to canonical IDs | Available and operational |
| **Alpha Vantage** (quotes, OHLCV, 50+ technical indicators, macro) | ✅ BSE via `.BSE` suffix | RELIANCE.BSE quote for 27 Nov returned | Available and operational (free-tier rate limits apply) |
| **Stocklake** (`get_stock`: price, fundamentals, indicators, analyst consensus) | ✅ `.NS` symbols | Full record. Price as of 27 Nov, ~15-min delayed, analyst target included | Available and operational (some fields Pro-tier only) |
| **Financial Modeling Prep** | Partial | `quote` → "requires a higher plan" | Requires subscription upgrade |
| **Stockpulse** (buzz/sentiment) | ❓ | "Reliance Industries" lookup returned no match | Operational, but Indian coverage poor |
| **Stocktwits** (social sentiment) | Mostly US | Authenticated session confirmed | Available and operational (social opinion, not verified info) |
| **ValuEdge, StockLens, Stock reading, StockPortfolio.pro** | Mostly US (StockPortfolio = SEC only) | Not tested in depth | Available; limited India value |
| **EODHD plugin**, **FinSharpe** (screener, F&O, quant, backtesting, filings) | FinSharpe is India-focused | — | Available but not authenticated (needs `/mcp` sign-in) |
| **Bigdata.com** | Global | "Incompatible auth server" | Not available (connection failure) |
| **airesearch** | — | HTTP 401 | Available but credentials rejected |

## 4. News & sentiment connectors

| Connector | Result | Classification |
|---|---|---|
| **Webz.io news search** | Returned Indian business news on Reliance (CNBC-TV18, Mint) with source, date and URL | Available and operational |
| **NewsMCP** (story clustering + corroboration counts) | Health check OK | Available and operational |
| **Newsverum** (sourced economic stories, IN edition) | Returned RBI forex-reserves story | Available and operational |
| **Stocktwits** | See above | Social opinion. Must be labelled as unverified. |

## 5. Production data providers (for the deployed app)

Pricing is from public pages found today. **All figures must be re-confirmed with the vendor before signing anything.**

| Provider | What you get | Real-time? | Indicative price | Redistribution to *your app's users* |
|---|---|---|---|---|
| **NSE Data & Analytics** (official) | Real-time, 15-min delayed, EOD, snapshots | Licensed | 1-min snapshot / 15-min delayed reportedly ~₹1.2 lakh/yr. Website and mobile app are licensed separately. | ✅ Legal path, but expensive and needs written agreement |
| **BSE information products** | Similar | Licensed | Per BSE pricing sheet | ✅ With licence |
| **Authorized vendors: TrueData, Global Datafeeds** | Real-time ticks + historical, NSE/MCX | Yes | TrueData API ~₹1,600–2,600/mo + GST (undated reseller page), 50-symbol default. GDF: quote on request. **Exchange fees extra.** | ⚠️ Usually personal-use unless you sign a vendor redistribution deal |
| **Zerodha Kite Connect** | Real-time WebSocket + historical candles (historical add-on free since Feb 2025) | Yes | ₹500/mo per app | ❌ For the account holder's own use. Not a licence to serve data to other users. |
| **EODHD** | Global EOD, fundamentals, news | Delayed/EOD | Fundamentals $59.99/mo, All-in-One $99.99/mo. **Commercial use needs a custom enterprise plan.** NSE fundamentals depth unconfirmed. | ❌ Without enterprise plan |
| **Alpha Vantage** | BSE quotes/history, indicators | Delayed | Free tier very limited; premium from ~$50/mo (verify) | ❌ Without commercial terms |
| **Twelve Data / FMP** | Some Indian coverage | Delayed | Tiered; FMP plan here is too low | ❌ Without commercial terms |
| **stockinsights.ai** | Indian filings, financials, shareholding | n/a | Per their plans | Verify API/commercial terms |
| **Yahoo Finance unofficial endpoints** (used by the prototype app) | Broad | Delayed | Free | ❌ **Not licensed. Must not be used in production.** |

**Rules the design will follow:** no scraping NSE/BSE websites, delayed prices always labelled with their timestamp, and one adapter per provider so we can swap vendors.

## 6. Regulatory findings (India) — read before shipping "buy/sell"

| Topic | Finding | Consequence for MarketMind |
|---|---|---|
| **SEBI (Research Analysts) Regulations, 2014**, amended Aug 2025, master circular Jun 2025, FAQs Jul 2025 | Publishing buy/sell/hold research or price targets about listed securities **to the public** is research-analyst activity and needs RA registration. RAs using AI must disclose it and remain solely responsible for its output. | A public app that shows "Potential Buy, target ₹X, stop-loss ₹Y" is RA activity. A disclaimer doesn't change that. |
| **SEBI (Investment Advisers) Regulations, 2013** | Personalised advice ("given your portfolio, sell X") needs IA registration. | The portfolio agent and personal advisor must stay descriptive, or you need IA registration. |
| **SEBI Jan 2025 circular on AI tools** | RAs/IAs must disclose AI-tool use to clients. | Needed once registered. |
| **NSE/BSE data licensing** | Showing exchange data (even delayed) in a website or app given to others needs a licence. Website and app are separate mediums. | Budget item for any public release. |
| **DPDP Act 2023 + Rules** | Consent, purpose limitation, data-principal rights, breach notification. | Portfolio data is personal data. Consent screens, export/delete, retention policy. |

**Practical reading:** in **personal-use mode** (you are the only user, on your own data subscription), these constraints largely fall away. Releasing it to the public turns it into a regulated, licensed business. This is the main decision in `docs/architecture/ARCHITECTURE.md` §1.

*This is engineering research, not legal advice. A securities lawyer must confirm it before any public launch.*

## 7. Skills & AI providers

| Category | Available | Use in MarketMind |
|---|---|---|
| Indian equity research skills | `stockinsights-india-plugin:stock-research`, `finsharpe:*` (stock/MF/ETF analyst, needs auth), `tickerlayer:market-data`, `ultralayer:*` | Dev-time research and validation; design reference for agent prompts |
| Generic equity research | `bigdata-com:*` (connector broken), `eodhd-api:*` (needs auth), `stock-portfolio-valuation`, `market-researcher:*` | Reference only |
| Engineering | `engineering:*`, `aws-core:*`, `deploy-on-aws:*`, `audit-suite:*`, `mobile-app-design:*`, `claude-api` | Build process |
| LLM providers | Anthropic Claude (latest: Opus 5.5 / Sonnet 5.5 / Haiku 5.5). OpenAI, Gemini and open models need your API keys. | Provider-abstraction layer. Claude as default, others pluggable. **No LLM API keys are configured yet.** |
| Notifications | Gmail connector (needs auth). No FCM/Expo push, Telegram or WhatsApp credentials. | Expo Push (free) first. Telegram bot optional. |

## 8. Missing integrations (what's blocking what)

| Missing | Blocks | Needs from you |
|---|---|---|
| A production market-data contract | Live/EOD prices in the deployed app | Choose a provider and subscribe (budget) |
| Anthropic API key (or other LLM key) | AI reports, agents, advisor chat in the deployed app | Create a key; it goes in AWS Secrets Manager / local `.env`, never in code |
| AWS credentials | Phase N (deployment) and inspecting existing resources | Authorize the AWS connector or configure a profile, plus cost approval |
| Docker Desktop | Local Postgres/Timescale/Redis | Install (free for personal use) |
| Expo account | Cloud builds (EAS) and push notifications to iOS | Free account |
| Apple Developer account | iOS builds on a real iPhone / App Store | $99/yr (only if you want iOS) |
| GitHub repository | Commits per phase | Your OK to create a private repo |
