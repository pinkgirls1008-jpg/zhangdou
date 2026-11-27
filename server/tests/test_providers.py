import unittest
import io
import json
from unittest import mock
from urllib import error

from server.ocr_service import resolve_provider
from server.providers.base import OcrLine, OcrProviderError, OcrResult
from server.providers.google_vision import GoogleVisionProvider


class ProviderTypesTest(unittest.TestCase):
    def test_ocr_result_serializes_lines_and_duration(self):
        result = OcrResult(
            text="付款成功\nHK$36.80",
            lines=[
                OcrLine(text="付款成功", confidence=0.98, box=None),
                OcrLine(text="HK$36.80", confidence=0.95, box=[[0, 0], [1, 0], [1, 1], [0, 1]]),
            ],
            provider="mock",
            duration_ms=12,
        )

        payload = result.to_dict()

        self.assertEqual(payload["text"], "付款成功\nHK$36.80")
        self.assertEqual(payload["provider"], "mock")
        self.assertEqual(payload["durationMs"], 12)
        self.assertEqual(payload["lines"][1]["confidence"], 0.95)

    def test_ocr_rejects_non_finite_confidence(self):
        with self.assertRaises(ValueError):
            OcrLine(text="oops", confidence=float("nan"), box=None)

    def test_mock_provider_is_blocked_outside_tests(self):
        with self.assertRaisesRegex(RuntimeError, "only available"):
            resolve_provider({"APP_ENV": "production", "OCR_PROVIDER": "mock"})

    def test_google_requires_an_api_key(self):
        with self.assertRaisesRegex(ValueError, "API key"):
            GoogleVisionProvider("")

    def test_google_parses_document_text_and_language_hints(self):
        response_body = {
            "responses": [
                {
                    "fullTextAnnotation": {
                        "text": "付款成功\nHK$48.00",
                        "pages": [
                            {
                                "blocks": [
                                    {
                                        "paragraphs": [
                                            {
                                                "confidence": 0.97,
                                                "words": [
                                                    {
                                                        "symbols": [
                                                            {"text": "付"},
                                                            {"text": "款"},
                                                            {"text": "成"},
                                                            {"text": "功"},
                                                        ]
                                                    }
                                                ],
                                            }
                                        ]
                                    }
                                ]
                            }
                        ],
                    }
                }
            ]
        }
        http_response = mock.MagicMock()
        http_response.__enter__.return_value = http_response
        http_response.read.return_value = json.dumps(response_body).encode("utf-8")
        provider = GoogleVisionProvider("test-key", timeout_seconds=3)

        with mock.patch(
            "server.providers.google_vision.request.urlopen",
            return_value=http_response,
        ) as urlopen:
            result = provider.recognize(b"image", "image/png", ["zh-Hant-HK", "en"])

        self.assertEqual(result.text, "付款成功\nHK$48.00")
        self.assertEqual(result.lines[0].text, "付款成功")
        request_object = urlopen.call_args.args[0]
        request_payload = json.loads(request_object.data.decode("utf-8"))
        hints = request_payload["requests"][0]["imageContext"]["languageHints"]
        self.assertEqual(hints, ["zh-Hant-HK", "en"])

    def test_google_maps_quota_failure_to_retryable_error(self):
        provider = GoogleVisionProvider("test-key")
        response_body = io.BytesIO(b"")
        self.addCleanup(response_body.close)
        upstream_error = error.HTTPError(
            "https://example.test",
            429,
            "Too Many Requests",
            {},
            response_body,
        )

        with mock.patch(
            "server.providers.google_vision.request.urlopen",
            side_effect=upstream_error,
        ):
            with self.assertRaises(OcrProviderError) as caught:
                provider.recognize(b"image", "image/png", ["en"])

        self.assertEqual(caught.exception.code, "OCR_QUOTA_EXCEEDED")
        self.assertTrue(caught.exception.retryable)


if __name__ == "__main__":
    unittest.main()
