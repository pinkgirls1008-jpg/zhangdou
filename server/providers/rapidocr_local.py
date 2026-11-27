from __future__ import annotations

import io
import time

from PIL import Image

from .base import OcrLine, OcrProviderError, OcrResult


class RapidOcrLocalProvider:
    name = "rapidocr"

    def __init__(self) -> None:
        try:
            from rapidocr_onnxruntime import RapidOCR
        except ImportError as exc:
            raise OcrProviderError(
                "OCR_PROVIDER_NOT_INSTALLED",
                "RapidOCR is not installed in this environment.",
            ) from exc
        self._engine = RapidOCR()

    def recognize(
        self,
        image: bytes,
        content_type: str,
        languages: list[str],
    ) -> OcrResult:
        started = time.perf_counter()
        try:
            decoded = Image.open(io.BytesIO(image)).convert("RGB")
        except Exception as exc:
            raise OcrProviderError(
                "IMAGE_DECODE_FAILED",
                "The uploaded image could not be decoded.",
            ) from exc

        import numpy as np

        result, _elapsed = self._engine(np.asarray(decoded))
        lines: list[OcrLine] = []
        for item in result or []:
            box, text, confidence = item
            lines.append(
                OcrLine(
                    text=str(text),
                    confidence=float(confidence),
                    box=[[float(x), float(y)] for x, y in box],
                )
            )
        duration_ms = max(0, round((time.perf_counter() - started) * 1000))
        return OcrResult(
            text="\n".join(line.text for line in lines),
            lines=lines,
            provider=self.name,
            duration_ms=duration_ms,
        )
