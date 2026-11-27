from __future__ import annotations

import base64
import json
import time
from urllib import error, request

from .base import OcrLine, OcrProviderError, OcrResult


class GoogleVisionProvider:
    name = "google"

    def __init__(self, api_key: str, timeout_seconds: float = 25.0):
        if not api_key:
            raise ValueError("Google Vision API key is required")
        self.api_key = api_key
        self.timeout_seconds = timeout_seconds

    def recognize(
        self,
        image: bytes,
        content_type: str,
        languages: list[str],
    ) -> OcrResult:
        started = time.perf_counter()
        payload = {
            "requests": [
                {
                    "image": {"content": base64.b64encode(image).decode("ascii")},
                    "features": [{"type": "DOCUMENT_TEXT_DETECTION"}],
                    "imageContext": {"languageHints": languages},
                }
            ]
        }
        endpoint = (
            "https://vision.googleapis.com/v1/images:annotate"
            f"?key={self.api_key}"
        )
        http_request = request.Request(
            endpoint,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with request.urlopen(http_request, timeout=self.timeout_seconds) as response:
                body = json.loads(response.read().decode("utf-8"))
        except error.HTTPError as exc:
            if exc.code == 429:
                raise OcrProviderError(
                    "OCR_QUOTA_EXCEEDED",
                    "OCR quota is temporarily exhausted.",
                    retryable=True,
                ) from exc
            raise OcrProviderError(
                "OCR_UPSTREAM_ERROR",
                f"Cloud OCR returned HTTP {exc.code}.",
                retryable=exc.code >= 500,
            ) from exc
        except TimeoutError as exc:
            raise OcrProviderError(
                "OCR_UPSTREAM_TIMEOUT",
                "Cloud OCR did not finish in time.",
                retryable=True,
            ) from exc
        except error.URLError as exc:
            raise OcrProviderError(
                "OCR_UPSTREAM_UNAVAILABLE",
                "Cloud OCR could not be reached.",
                retryable=True,
            ) from exc
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise OcrProviderError(
                "OCR_UPSTREAM_MALFORMED",
                "Cloud OCR returned an unreadable response.",
            ) from exc

        responses = body.get("responses") or []
        if not responses:
            raise OcrProviderError(
                "OCR_UPSTREAM_MALFORMED",
                "Cloud OCR returned no result.",
            )
        result = responses[0]
        if result.get("error"):
            raise OcrProviderError(
                "OCR_UPSTREAM_ERROR",
                result["error"].get("message", "Cloud OCR failed."),
            )

        annotation = result.get("fullTextAnnotation") or {}
        text = annotation.get("text", "")
        lines: list[OcrLine] = []
        for page in annotation.get("pages", []):
            for block in page.get("blocks", []):
                for paragraph in block.get("paragraphs", []):
                    line_text = "".join(
                        symbol.get("text", "")
                        for word in paragraph.get("words", [])
                        for symbol in word.get("symbols", [])
                    )
                    if not line_text:
                        continue
                    confidence = float(paragraph.get("confidence", 0.0) or 0.0)
                    lines.append(OcrLine(line_text, confidence, None))

        if not text and lines:
            text = "\n".join(line.text for line in lines)
        duration_ms = max(0, round((time.perf_counter() - started) * 1000))
        return OcrResult(text=text, lines=lines, provider=self.name, duration_ms=duration_ms)
