"""MarketMind backend. Run locally: see backend/README.md (binds to 127.0.0.1; phone reaches it via `adb reverse`)."""
from fastapi import FastAPI

from .ai.service import get_provider
from .api.ai import router as ai_router
from .api.research import router as research_router
from .api.market import router as market_router
from .core.config import get_settings
from .core.security import install_log_redaction

install_log_redaction()
app = FastAPI(title="MarketMind API", version="0.5.0", docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(ai_router)
app.include_router(research_router)
app.include_router(market_router)


@app.get("/v1/health")
async def health() -> dict:
    """Unauthenticated liveness probe. Reveals configuration state only, never values."""
    s = get_settings()
    device_ok = bool(s.device_token and s.device_token.get_secret_value() not in ("", "change-me"))
    return {"status": "ok", "version": app.version, "ai_provider": get_provider().id,
            "gemini_configured": s.gemini_configured, "device_auth_configured": device_ok}
