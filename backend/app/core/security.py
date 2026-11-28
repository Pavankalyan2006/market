"""Device authentication and secret redaction."""
import hmac
import logging
import re

from fastapi import Header, HTTPException, status

from .config import get_settings

_SECRET_PATTERNS = [
    re.compile(r"AIza[0-9A-Za-z_\-]{20,}"),                     # Google API keys
    re.compile(r"\bAQ\.[0-9A-Za-z_\-]{20,}"),                  # Google AI Studio keys (newer "AQ." format)
    re.compile(r"(?i)bearer\s+[A-Za-z0-9._~+/=\-]+"),          # bearer tokens
    re.compile(r"(?i)authorization\s*[=:]\s*[^\r\n]*"),        # whole Authorization header value
    re.compile(r"(?i)(api[_-]?key|token|secret|password)\s*[=:]\s*[^\s,;]+"),
]


def redact(text: str) -> str:
    for p in _SECRET_PATTERNS:
        text = p.sub("[REDACTED]", text)
    return text


class RedactingFilter(logging.Filter):
    """Ensures keys/tokens never reach logs, even inside exception messages."""

    def filter(self, record: logging.LogRecord) -> bool:
        # Format first (so %d etc. keep working), then redact the final text.
        try:
            message = record.getMessage()
        except Exception:
            message = str(record.msg)
        record.msg, record.args = redact(message), None
        return True


def install_log_redaction() -> None:
    root = logging.getLogger()
    for h in root.handlers or [logging.StreamHandler()]:
        h.addFilter(RedactingFilter())
        if h not in root.handlers:
            root.addHandler(h)
    root.setLevel(logging.INFO)


async def require_device(authorization: str | None = Header(default=None)) -> None:
    """Every app-facing endpoint requires the per-installation device token."""
    expected = get_settings().device_token
    if not expected or expected.get_secret_value() in ("", "change-me"):
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Server not configured: set MARKETMIND_DEVICE_TOKEN in backend/.env")
    given = (authorization or "").removeprefix("Bearer ").strip()
    if not hmac.compare_digest(given.encode(), expected.get_secret_value().encode()):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or missing device token")
