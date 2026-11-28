"""Server-side configuration. Secrets come only from the environment / .env on the server."""
from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", env_file_encoding="utf-8", extra="ignore")

    gemini_api_key: SecretStr | None = Field(default=None, alias="GEMINI_API_KEY")
    device_token: SecretStr | None = Field(default=None, alias="MARKETMIND_DEVICE_TOKEN")

    model_complex_reasoning: str = Field(default="gemini-4-hydrogen", alias="MM_MODEL_COMPLEX_REASONING")
    model_general_research: str = Field(default="gemini-4-hydrogen", alias="MM_MODEL_GENERAL_RESEARCH")
    model_fast_agent: str = Field(default="gemini-3.5-flash-lite", alias="MM_MODEL_FAST_AGENT")
    model_summarization: str = Field(default="gemini-3.5-flash-lite", alias="MM_MODEL_SUMMARIZATION")
    model_classification: str = Field(default="gemini-3.1-flash-lite", alias="MM_MODEL_CLASSIFICATION")
    model_embeddings: str = Field(default="gemini-embedding-2", alias="MM_MODEL_EMBEDDINGS")

    model_fallbacks: str = Field(default="gemini-3.8-flash,gemini-3.5-flash-lite", alias="MM_MODEL_FALLBACKS")
    ai_timeout_seconds: int = Field(default=60, alias="MM_AI_TIMEOUT_SECONDS")

    ai_daily_budget_usd: float = Field(default=1.0, alias="MM_AI_DAILY_BUDGET_USD")
    ai_max_tool_steps: int = Field(default=8, alias="MM_AI_MAX_TOOL_STEPS")
    ai_requests_per_minute: int = Field(default=30, alias="MM_AI_REQUESTS_PER_MINUTE")

    data_dir: Path = ROOT / "data"

    @property
    def gemini_configured(self) -> bool:
        k = self.gemini_api_key.get_secret_value() if self.gemini_api_key else ""
        return bool(k) and k != "your-gemini-api-key-here"


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    s.data_dir.mkdir(parents=True, exist_ok=True)
    return s
