"""Provider selection. Tests swap in a fake provider via set_provider()."""
from .gemini import GeminiAIProvider
from .provider import AIProvider

_provider: AIProvider = GeminiAIProvider()


def get_provider() -> AIProvider:
    return _provider


def set_provider(p: AIProvider) -> None:
    global _provider
    _provider = p
