"""AI endpoints used by the Android app. All require the device token."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..ai.provider import AINotConfigured, ChatMessage, ProviderUnavailable
from ..ai.registry import Role, registry_table
from ..ai.service import get_provider
from ..ai.usage import BudgetExceeded, RateLimited
from ..core.security import require_device
from ..tools.registry import build_tools

router = APIRouter(prefix="/v1/ai", dependencies=[Depends(require_device)])

SYSTEM = """You are MarketMind's research assistant for Indian equities (NSE/BSE).
Rules:
- Get every price, indicator, news item and holding by calling the tools. Never state a number that did not come from a tool result in this conversation. Do not do your own arithmetic on prices beyond simple comparisons; use the computed indicator values.
- Prices are delayed or end-of-day: always state the price_time and never call them live.
- Cite sources: for news give publisher, date and link; for numbers say which tool/data source produced them.
- Separate clearly: verified facts, calculated indicators, statistical estimates, analyst opinions, and your own interpretation.
- This is research and education, not personalised investment advice. Do not tell the user to buy or sell or how much. Lay out evidence for and against, risks, what to monitor and what would invalidate the view. Suggest a SEBI-registered adviser for personal decisions.
- If a tool fails or data is missing, say so plainly. Be concise; use Indian formatting (₹, lakh, crore)."""


class Holding(BaseModel):
    symbol: str = Field(max_length=25)
    qty: float = Field(ge=0)
    avg_cost: float = Field(ge=0)


class ChatIn(BaseModel):
    messages: list[dict] = Field(min_length=1, max_length=24)
    portfolio: list[Holding] | None = Field(default=None, max_length=200)
    share_portfolio: bool = False


class ToolCallOut(BaseModel):
    name: str
    ok: bool
    error: str | None = None


class ChatOut(BaseModel):
    text: str
    model: str
    request_id: str
    tool_calls: list[ToolCallOut]
    sources: list[dict]
    generated_at: str
    provider: Literal["gemini"] = "gemini"


def _history(msgs: list[dict]) -> list[ChatMessage]:
    out = []
    for m in msgs:
        role, text = m.get("role"), m.get("text")
        if role not in ("user", "assistant") or not isinstance(text, str) or not text.strip():
            raise HTTPException(422, "Each message needs role user|assistant and non-empty text")
        out.append(ChatMessage(role, text[:8000]))
    if out[-1].role != "user":
        raise HTTPException(422, "Last message must be from the user")
    return out


def _errors(e: Exception) -> HTTPException:
    if isinstance(e, AINotConfigured):
        return HTTPException(503, {"code": "gemini_not_configured", "message": str(e)})
    if isinstance(e, BudgetExceeded):
        return HTTPException(429, {"code": "ai_budget_exceeded", "message": str(e)})
    if isinstance(e, ProviderUnavailable):
        return HTTPException(503, {"code": "ai_busy", "message": str(e)})
    if isinstance(e, RateLimited):
        return HTTPException(429, {"code": "ai_rate_limited", "message": str(e)})
    return HTTPException(502, {"code": "ai_error", "message": "The AI provider returned an error. Try again shortly."})


@router.post("/chat", response_model=ChatOut)
async def chat(body: ChatIn) -> ChatOut:
    perms = {"market_data:read", "news:read"} | ({"portfolio:read"} if body.share_portfolio else set())
    tools = build_tools([h.model_dump() for h in body.portfolio] if body.share_portfolio and body.portfolio else None)
    now = datetime.now(timezone.utc).isoformat()
    try:
        r = await get_provider().generate_with_tools(_history(body.messages), tools, allowed_permissions=perms,
                                                     role=Role.GENERAL_RESEARCH, system=f"{SYSTEM}\nCurrent UTC time: {now}")
    except HTTPException:
        raise
    except Exception as e:
        raise _errors(e) from e
    sources = [s for c in r.tool_calls for s in c.sources]
    return ChatOut(text=r.text, model=r.model, request_id=r.request_id, tool_calls=[ToolCallOut(name=c.name, ok=c.ok, error=c.error) for c in r.tool_calls],
                   sources=sources[:20], generated_at=now)


class ResearchNote(BaseModel):
    """Validated structure for a single-stock research note."""
    symbol: str
    as_of: str = Field(description="price_time of the data used")
    outlook: Literal["positive", "mildly positive", "neutral", "mildly negative", "negative", "insufficient evidence"]
    summary: str = Field(max_length=1200)
    bullish_factors: list[str] = Field(max_length=8)
    bearish_factors: list[str] = Field(max_length=8)
    key_risks: list[str] = Field(max_length=8)
    catalysts_to_watch: list[str] = Field(max_length=8)
    invalidation_conditions: list[str] = Field(max_length=6)
    open_questions: list[str] = Field(max_length=6)
    confidence: Literal["low", "medium", "high"]
    citations: list[str] = Field(description="publisher + link for each news item used, or tool name for computed data", max_length=15)


class NoteIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=25)


class NoteOut(BaseModel):
    note: ResearchNote
    model: str
    request_id: str
    tool_calls: list[ToolCallOut]
    generated_at: str


@router.post("/research-note", response_model=NoteOut)
async def research_note(body: NoteIn) -> NoteOut:
    p = get_provider()
    now = datetime.now(timezone.utc).isoformat()
    try:
        gathered = await p.generate_with_tools(
            [ChatMessage("user", f"Research {body.symbol} for an analyst-style note. Call technical_snapshot, get_quotes and company_news, "
                                 "then write the evidence you found with exact numbers, timestamps and sources.")],
            build_tools(), allowed_permissions={"market_data:read", "news:read"}, role=Role.COMPLEX_REASONING, system=SYSTEM)
        note = await p.generate_structured_output(
            f"Convert this gathered evidence into the research note schema. Use only facts present in it; if evidence is thin, "
            f"set outlook to 'insufficient evidence' and confidence 'low'.\n\nEVIDENCE:\n{gathered.text}",
            ResearchNote, role=Role.GENERAL_RESEARCH, system=SYSTEM)
    except Exception as e:
        raise _errors(e) from e
    return NoteOut(note=note, model=gathered.model, request_id=gathered.request_id,
                   tool_calls=[ToolCallOut(name=c.name, ok=c.ok, error=c.error) for c in gathered.tool_calls], generated_at=now)


@router.get("/health")
async def ai_health() -> dict:
    return await get_provider().check_health()


@router.get("/usage")
async def ai_usage() -> dict:
    return get_provider().get_usage()


@router.get("/models")
async def ai_models() -> dict:
    try:
        return {"models": await get_provider().get_model_capabilities(), "validated_against_live_list": True}
    except AINotConfigured:
        return {"models": registry_table(), "validated_against_live_list": False}
