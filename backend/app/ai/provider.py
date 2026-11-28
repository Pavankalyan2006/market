"""Provider-independent AI interface. Agents and API routes depend only on this."""
from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, AsyncIterator, Awaitable, Callable, TypeVar

from pydantic import BaseModel

from .registry import Role

T = TypeVar("T", bound=BaseModel)


@dataclass
class ToolSpec:
    """A tool the model may REQUEST. The backend validates arguments and executes it; the model never runs code."""
    name: str
    description: str
    parameters: dict[str, Any]             # JSON schema for arguments
    run: Callable[[dict[str, Any]], Awaitable[Any]]
    permission: str = "market_data:read"   # see docs/AGENT_TOOL_PERMISSIONS.md


@dataclass
class ChatMessage:
    role: str   # "user" | "assistant"
    text: str


@dataclass
class ToolCallRecord:
    name: str
    arguments: dict[str, Any]
    ok: bool
    error: str | None = None
    sources: list[dict] = field(default_factory=list)


@dataclass
class ToolRunResult:
    text: str
    tool_calls: list[ToolCallRecord]
    model: str
    request_id: str
    finish_reason: str | None = None


class AIProvider(ABC):
    id: str

    @abstractmethod
    async def generate_text(self, prompt: str, *, role: Role = Role.GENERAL_RESEARCH, system: str | None = None) -> str: ...

    @abstractmethod
    async def generate_structured_output(self, prompt: str, schema: type[T], *, role: Role = Role.GENERAL_RESEARCH, system: str | None = None) -> T: ...

    @abstractmethod
    async def generate_with_tools(self, history: list[ChatMessage], tools: list[ToolSpec], *, allowed_permissions: set[str],
                                  role: Role = Role.GENERAL_RESEARCH, system: str | None = None) -> ToolRunResult: ...

    @abstractmethod
    async def generate_embedding(self, texts: list[str]) -> list[list[float]]: ...

    async def summarize(self, text: str, *, max_words: int = 120) -> str:
        return await self.generate_text(f"Summarize in at most {max_words} words. Keep numbers exactly as written.\n\n{text}",
                                         role=Role.SUMMARIZATION)

    async def classify(self, text: str, labels: list[str]) -> str:
        out = (await self.generate_text(f"Classify the text into exactly one of: {', '.join(labels)}. Reply with the label only.\n\n{text}",
                                        role=Role.CLASSIFICATION)).strip()
        return out if out in labels else "unknown"

    @abstractmethod
    def stream_response(self, prompt: str, *, role: Role = Role.GENERAL_RESEARCH, system: str | None = None) -> AsyncIterator[str]: ...

    @abstractmethod
    async def check_health(self) -> dict[str, Any]: ...

    @abstractmethod
    def get_usage(self) -> dict[str, Any]: ...

    @abstractmethod
    async def get_model_capabilities(self) -> list[dict[str, Any]]: ...


class AINotConfigured(RuntimeError):
    """Raised when GEMINI_API_KEY is missing. The API turns this into a clear setup message, never a fake answer."""


class ProviderUnavailable(RuntimeError):
    """Every model in the fallback chain was overloaded, rate-limited or timed out."""
