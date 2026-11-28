# Skills inventory (Claude Code, development-time)

*Split from SKILLS_AND_MCP_INVENTORY.md, 28 Nov 2026. Development-time only: none of this is available to app users.*


### Skills installed for this project
| Name | Source / commit | Maintainer | Purpose | Dependencies / permissions | Risk | Status |
|---|---|---|---|---|---|---|
| gemini-api-dev | github.com/google-gemini/gemini-skills @ `c4d0c62c1240` (Apache-2.0, 4.8k★) | Google (org) | Current Gemini SDK, model and API guidance | None. Docs only, no scripts. | Low. Reviewed; contains no install commands or key handling. | **Installed** at `MarketMind/.claude/skills/gemini-api-dev` by copying the files. The third-party `npx skills` installer was not run. |

### Skills already available in Claude Code (not installed by me) and relevant to the stages ahead
`engineering:*` (architecture, testing-strategy, code-review), `audit-suite:*` (security, perf, a11y audits), `aws-core:*` and `deploy-on-aws:*` (CDK, deployment), `data:*` (analysis, SQL), `mobile-app-design:*`, `stockinsights-india-plugin:stock-research`, `finsharpe:*` (needs sign-in), `eodhd-api:*` (needs sign-in), `bigdata-com:*` (connector broken), `security-review`, `simplify`, `code-review`.

### Candidates evaluated but not installed
| Candidate | Decision | Reason |
|---|---|---|
| gemini-live-api-dev, gemini-omni-flash-api (same repo) | Rejected | Voice and video generation aren't needed. omni-flash ships Python scripts that would need separate review. |
| LangGraph, RAG, time-series, React Native, Postgres skills from unknown registries | Deferred | Install per stage, only from first-party or well-maintained sources, after review. |


Also available, not installed: LangGraph/RAG/time-series skills from unverified registries, deferred until reviewed.
