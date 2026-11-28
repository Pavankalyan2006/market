# Gemini model configuration

Model IDs live **only** in `backend/app/ai/registry.py` (prices) and `backend/app/core/config.py` (role → model defaults). Override any role in `backend/.env`. At runtime `GET /v1/ai/models` and `/v1/ai/health` validate each configured ID against `client.models.list()`.

| Role | Env var | Default | Why | Free tier | Paid $/1M in / out |
|---|---|---|---|---|---|
| Complex research reasoning | `MM_MODEL_COMPLEX_REASONING` | `gemini-4-hydrogen` | Gemini 4 reasoning with a free tier. Switch to `gemini-4-carbon` (strongest) once billing is enabled. | Yes | 1.50 / 7.50 |
| General research / chat | `MM_MODEL_GENERAL_RESEARCH` | `gemini-4-hydrogen` | Balanced agentic and tool-calling model | Yes | 1.50 / 7.50 |
| Fast agent operations | `MM_MODEL_FAST_AGENT` | `gemini-3.5-flash-lite` | Lowest latency in the current generation | Yes | 0.30 / 2.50 |
| Summarisation | `MM_MODEL_SUMMARIZATION` | `gemini-3.5-flash-lite` | Cheap and fast | Yes | 0.30 / 2.50 |
| Classification | `MM_MODEL_CLASSIFICATION` | `gemini-3.1-flash-lite` | Cheapest | Yes | 0.25 / 1.50 |
| Embeddings | `MM_MODEL_EMBEDDINGS` | `gemini-embedding-2` | Current multimodal embedding model | Yes | 0.20 / — |

Reference prices for upgrades: `gemini-4-carbon` and `gemini-4-argon` cost $2/$10 until 30 Nov 2026, then **$4/$20 from 1 Dec 2026**. `gemini-4-neon` costs $3/$15. `gemini-3.8-flash` costs $0.75/$3.75, then $1.50/$7.50 from 1 Jan 2027. The registry encodes these dates so cost estimates switch automatically.

Deprecations from the official model page (read 28 Nov 2026): `gemini-2.5-flash` and `gemini-2.5-pro` reroute on 1 Dec 2026, and the `gemini-2.0-*` models are shut down. **Do not use them.**

Sources: [models](https://aistudio.google.com/docs/models), [pricing](https://aistudio.google.com/docs/pricing), [rate limits](https://aistudio.google.com/docs/rate-limits). Re-check before production, because prices change.
