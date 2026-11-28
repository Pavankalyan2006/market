"""Gemini implementation of AIProvider (official google-genai SDK, generate_content API).

Design rules:
- Automatic function calling is DISABLED. The model only *requests* tools; we validate permissions and arguments,
  run the tool ourselves, and send back the result. The model never sees credentials.
- Every call goes through the usage tracker (budget + rate limit) and is recorded with token counts.
- 429 / 5xx are retried with exponential backoff; other errors surface as-is.
"""
from __future__ import annotations

import asyncio
import json
import logging
import random
import uuid
from typing import Any, AsyncIterator

from google import genai
from google.genai import errors, types
from pydantic import ValidationError

from ..core.config import get_settings
from ..core.security import redact
from .provider import AINotConfigured, AIProvider, ChatMessage, T, ToolCallRecord, ToolRunResult, ToolSpec
from .registry import Role, model_for, registry_table
from .usage import usage

log = logging.getLogger("marketmind.ai")
_RETRYABLE = {429, 500, 502, 503, 504}


class GeminiAIProvider(AIProvider):
    id = "gemini"

    def __init__(self) -> None:
        self._client: genai.Client | None = None
        self._available_models: set[str] | None = None

    # ---------- plumbing ----------
    @property
    def client(self) -> genai.Client:
        s = get_settings()
        if not s.gemini_configured:
            raise AINotConfigured("GEMINI_API_KEY is not set on the server. See docs/GEMINI_SETUP.md.")
        if self._client is None:
            self._client = genai.Client(api_key=s.gemini_api_key.get_secret_value())  # type: ignore[union-attr]
        return self._client

    async def _call(self, role: Role, request_id: str, *, contents: Any, config: types.GenerateContentConfig) -> types.GenerateContentResponse:
        model = model_for(role)
        client = self.client            # raises AINotConfigured before any budget/rate check
        usage.check_allowed()
        delay = 1.0
        for attempt in range(4):
            try:
                resp = await client.aio.models.generate_content(model=model, contents=contents, config=config)
                u = resp.usage_metadata
                usage.record(request_id=request_id, model=model, role=role.value,
                             input_tokens=(u.prompt_token_count or 0) if u else 0,
                             output_tokens=(u.candidates_token_count or 0) if u else 0,
                             thought_tokens=(u.thoughts_token_count or 0) if u else 0)
                return resp
            except errors.APIError as e:
                if e.code in _RETRYABLE and attempt < 3:
                    await asyncio.sleep(delay + random.random() * 0.5)
                    delay *= 2
                    continue
                usage.record(request_id=request_id, model=model, role=role.value, input_tokens=0, output_tokens=0, ok=False, error=f"{e.code}")
                log.warning("Gemini error %s on %s: %s", e.code, model, redact(str(e))[:300])
                raise
        raise RuntimeError("unreachable")

    @staticmethod
    def _text(resp: types.GenerateContentResponse) -> str:
        try:
            return (resp.text or "").strip()
        except ValueError:
            return ""

    # ---------- AIProvider ----------
    async def generate_text(self, prompt: str, *, role: Role = Role.GENERAL_RESEARCH, system: str | None = None) -> str:
        resp = await self._call(role, uuid.uuid4().hex, contents=prompt, config=types.GenerateContentConfig(system_instruction=system))
        return self._text(resp)

    async def generate_structured_output(self, prompt: str, schema: type[T], *, role: Role = Role.GENERAL_RESEARCH, system: str | None = None) -> T:
        cfg = types.GenerateContentConfig(system_instruction=system, response_mime_type="application/json",
                                          response_json_schema=schema.model_json_schema())
        last_err: Exception | None = None
        for _ in range(2):  # one repair attempt if the JSON fails validation
            resp = await self._call(role, uuid.uuid4().hex, contents=prompt, config=cfg)
            try:
                return schema.model_validate_json(self._text(resp))
            except ValidationError as e:
                last_err = e
        raise ValueError(f"Model output failed schema validation: {last_err}")

    async def generate_with_tools(self, history: list[ChatMessage], tools: list[ToolSpec], *, allowed_permissions: set[str],
                                  role: Role = Role.GENERAL_RESEARCH, system: str | None = None) -> ToolRunResult:
        request_id = uuid.uuid4().hex
        permitted = {t.name: t for t in tools if t.permission in allowed_permissions}
        decls = [types.FunctionDeclaration(name=t.name, description=t.description, parameters_json_schema=t.parameters) for t in permitted.values()]
        cfg = types.GenerateContentConfig(
            system_instruction=system,
            tools=[types.Tool(function_declarations=decls)] if decls else None,
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
        )
        contents: list[types.Content] = [
            types.Content(role="user" if m.role == "user" else "model", parts=[types.Part.from_text(text=m.text)]) for m in history
        ]
        calls: list[ToolCallRecord] = []
        max_steps = get_settings().ai_max_tool_steps
        for _step in range(max_steps):
            resp = await self._call(role, request_id, contents=contents, config=cfg)
            cand = resp.candidates[0] if resp.candidates else None
            fcalls = resp.function_calls or []
            if not fcalls:
                return ToolRunResult(self._text(resp) or "(no answer)", calls, model_for(role), request_id,
                                     str(cand.finish_reason) if cand and cand.finish_reason else None)
            if cand and cand.content:
                contents.append(cand.content)
            responses: list[types.Part] = []
            for fc in fcalls:
                name, args = fc.name or "", dict(fc.args or {})
                tool = permitted.get(name)
                if tool is None:
                    rec = ToolCallRecord(name, args, False, "tool not permitted")
                    payload: dict[str, Any] = {"error": f"Tool '{name}' is not available to this agent."}
                else:
                    try:
                        result = await tool.run(args)
                        payload = {"result": json.loads(json.dumps(result, default=str))}
                        rec = ToolCallRecord(name, args, True, sources=_extract_sources(result))
                    except Exception as e:  # tool failure is reported to the model, never hidden
                        payload = {"error": f"Tool failed: {redact(str(e))[:300]}"}
                        rec = ToolCallRecord(name, args, False, redact(str(e))[:300])
                calls.append(rec)
                responses.append(types.Part.from_function_response(name=name, response=payload))
            contents.append(types.Content(role="user", parts=responses))
        return ToolRunResult("Stopped after the maximum number of research steps. Try a narrower question.", calls, model_for(role), request_id, "max_steps")

    async def generate_embedding(self, texts: list[str]) -> list[list[float]]:
        model = model_for(Role.EMBEDDINGS)
        client = self.client
        usage.check_allowed()
        resp = await client.aio.models.embed_content(model=model, contents=texts)
        usage.record(request_id=uuid.uuid4().hex, model=model, role=Role.EMBEDDINGS.value,
                     input_tokens=sum(len(t) // 4 for t in texts), output_tokens=0)
        return [list(e.values or []) for e in (resp.embeddings or [])]

    async def stream_response(self, prompt: str, *, role: Role = Role.GENERAL_RESEARCH, system: str | None = None) -> AsyncIterator[str]:  # type: ignore[override]
        client = self.client
        usage.check_allowed()
        model = model_for(role)
        stream = await client.aio.models.generate_content_stream(model=model, contents=prompt,
                                                                       config=types.GenerateContentConfig(system_instruction=system))
        out_tokens = in_tokens = 0
        async for chunk in stream:
            if chunk.usage_metadata:
                in_tokens = chunk.usage_metadata.prompt_token_count or in_tokens
                out_tokens = chunk.usage_metadata.candidates_token_count or out_tokens
            t = self._text(chunk)
            if t:
                yield t
        usage.record(request_id=uuid.uuid4().hex, model=model, role=role.value, input_tokens=in_tokens, output_tokens=out_tokens)

    async def get_model_capabilities(self) -> list[dict[str, Any]]:
        """Validates the configured registry against the live model list."""
        if self._available_models is None:
            names: set[str] = set()
            pager = await self.client.aio.models.list()
            async for m in pager:
                if m.name:
                    names.add(m.name.removeprefix("models/"))
            self._available_models = names
        return [{**row, "available": row["model"] in self._available_models} for row in registry_table()]

    async def check_health(self) -> dict[str, Any]:
        s = get_settings()
        if not s.gemini_configured:
            return {"provider": "gemini", "status": "not_configured", "detail": "Set GEMINI_API_KEY in backend/.env (see docs/GEMINI_SETUP.md)"}
        try:
            caps = await self.get_model_capabilities()
            missing = [c["model"] for c in caps if not c["available"]]
            return {"provider": "gemini", "status": "degraded" if missing else "ok", "unavailable_models": missing}
        except errors.APIError as e:
            return {"provider": "gemini", "status": "error", "detail": f"HTTP {e.code}: {redact(str(e))[:200]}"}
        except Exception as e:
            return {"provider": "gemini", "status": "error", "detail": redact(str(e))[:200]}

    def get_usage(self) -> dict[str, Any]:
        return usage.summary()


def _extract_sources(result: Any) -> list[dict]:
    """Collect {title,url,publisher,date} from tool results so answers can cite them."""
    out: list[dict] = []

    def walk(x: Any) -> None:
        if isinstance(x, dict):
            if "link" in x or "url" in x:
                out.append({k: x.get(k) for k in ("title", "publisher", "link", "url", "date", "source") if x.get(k)})
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)

    walk(result)
    return out[:20]
