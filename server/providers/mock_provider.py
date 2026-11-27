import time

from .base import OcrLine, OcrResult


class MockOcrProvider:
    name = "mock"

    def recognize(
        self,
        image: bytes,
        content_type: str,
        languages: list[str],
    ) -> OcrResult:
        started = time.perf_counter()
        lines = [
            OcrLine("付款成功", 0.99, None),
            OcrLine("HK$36.80", 0.98, None),
            OcrLine("2026年11月18日 21:18", 0.97, None),
            OcrLine("谭仔米线", 0.96, None),
        ]
        duration_ms = max(0, round((time.perf_counter() - started) * 1000))
        return OcrResult(
            text="\n".join(line.text for line in lines),
            lines=lines,
            provider=self.name,
            duration_ms=duration_ms,
        )
