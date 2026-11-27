from __future__ import annotations

from .providers.base import OcrProvider
from .providers.google_vision import GoogleVisionProvider
from .providers.mock_provider import MockOcrProvider
from .providers.rapidocr_local import RapidOcrLocalProvider


def resolve_provider(config: dict) -> OcrProvider | None:
    provider_name = str(config.get("OCR_PROVIDER", "")).strip().lower()
    if not provider_name:
        return None
    if provider_name == "mock":
        if config.get("APP_ENV") != "test":
            raise RuntimeError("Mock OCR is only available in the test environment.")
        return MockOcrProvider()
    if provider_name == "google":
        return GoogleVisionProvider(
            api_key=str(config.get("GOOGLE_VISION_API_KEY", "")),
            timeout_seconds=float(config.get("OCR_TIMEOUT_SECONDS", 25)),
        )
    if provider_name == "rapidocr":
        return RapidOcrLocalProvider()
    raise RuntimeError(f"Unknown OCR provider: {provider_name}")
