# Agent evaluation report

Pipeline `research-pipeline-1.0.0` (LangGraph 1.2.24). Specialists run on the `fast_agent` role (`gemini-3.5-flash-lite`). Adversarial and final run on `complex_reasoning` (`gemini-4-hydrogen`, falling back to `gemini-3.8-flash` → `gemini-3.5-flash-lite`).

| Agent | Evidence scope (its "tools") | Output schema | Timeout | Live result (RELIANCE, run 2) |
|---|---|---|---|---|
| Market Intelligence | market | AgentFinding | 90 s | neutral · low |
| Fundamental | fundamental | AgentFinding | 90 s | insufficient evidence (no data) ✔ correct behaviour |
| Technical | price, technical | AgentFinding | 90 s | positive · high |
| News | news | AgentFinding | 90 s | insufficient evidence |
| Sentiment | news, technical | AgentFinding | 90 s | neutral · medium |
| Quantitative | quant, risk, forecast | AgentFinding | 90 s | mixed · high |
| Valuation | valuation, fundamental | AgentFinding | 90 s | insufficient evidence ✔ |
| Event | event, news | AgentFinding | 90 s | insufficient evidence |
| Risk | risk, quant, event | AgentFinding | 90 s | neutral · high |
| Stock Prediction | deterministic engine (no LLM) | forecast JSON | — | 7 horizons, all baseline-only after the calibration fix |
| Opportunity Discovery | on-device scanner (Phase 1) | — | — | not yet server-side |
| Adversarial | all findings + all evidence | AdversarialReview | 120 s | run 1: caught the +24% data bug (critical); run 2: 3 objections (2 material, 1 minor) |
| Research Auditor | deterministic code | audit JSON | — | run 2: passed; 60 citations, 0 invalid |
| Final Intelligence | findings + objections + audit + signal | FinalReport | 150 s | run 2: ok, low confidence; disagreements listed |

## Observations
- Agents run as independent calls (parallel LangGraph branches). A failure in one is contained (tested).
- **Agent overconfidence.** The adversarial agent repeatedly challenged "high" confidence claims from the technical, quant and risk agents. This was valid: the quant agent claimed high confidence while the forecasts were baseline-only.
- **Memory policy:** none across runs. Each run is stateless apart from the saved report. No user data reaches the agents except the evidence for that stock.
- **Retry policy:** provider-level retries (2 per model), then the fallback chain; agent-level timeout; a failed agent is recorded with its error.
