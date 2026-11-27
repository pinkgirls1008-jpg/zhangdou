from __future__ import annotations

from dataclasses import asdict, dataclass
import math
from typing import Protocol


class OcrProviderError(RuntimeError):
    def __init__(self, code: str, message: str, retryable: bool = False):
        super().__init__(message)
        self.code = code
        self.retryable = retryable


@dataclass(frozen=True)
class OcrLine:
    text: str
    confidence: float
    box: list[list[float]] | None

    def __post_init__(self) -> None:
        if not math.isfinite(self.confidence):
            raise ValueError("confidence must be finite")

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(frozen=True)
class OcrResult:
    text: str
    lines: list[OcrLine]
    provider: str
    duration_ms: int

    def to_dict(self) -> dict:
        return {
            "text": self.text,
            "lines": [line.to_dict() for line in self.lines],
            "provider": self.provider,
            "durationMs": self.duration_ms,
        }


class OcrProvider(Protocol):
    name: str

    def recognize(
        self,
        image: bytes,
        content_type: str,
        languages: list[str],
    ) -> OcrResult:
        ...
