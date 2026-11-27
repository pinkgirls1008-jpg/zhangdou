from __future__ import annotations

import hashlib
from dataclasses import replace
from pathlib import Path
import os
from datetime import datetime, timedelta, timezone

from flask import Flask, jsonify, request, send_from_directory

from .bill_extractor import (
    BillExtractionError,
    extract_bill_bytes,
    extract_pdf_page_images,
)
from .image_preprocessor import ImagePreprocessError, normalize_for_ocr
from .ocr_service import resolve_provider
from .providers.base import OcrProviderError
from .rate_limit import OcrRateLimiter
from .transaction_parser import parse_bill_transactions, parse_transactions


APP_VERSION = "0.4.3-beta"
ALLOWED_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".heic", ".heif", ".webp"}
SUPPORTED_LANGUAGES = ["zh-Hans", "zh-Hant-HK", "en"]


def _error(code: str, message: str, status: int, retryable: bool = False):
    return (
        jsonify(
            {
                "ok": False,
                "error": {
                    "code": code,
                    "message": message,
                    "retryable": retryable,
                },
            }
        ),
        status,
    )


def create_app(config: dict | None = None) -> Flask:
    root = Path(__file__).resolve().parent.parent
    app = Flask(__name__, static_folder=None)
    app.config.update(
        APP_ENV=os.environ.get("APP_ENV", "development"),
        OCR_PROVIDER=os.environ.get("OCR_PROVIDER", ""),
        GOOGLE_VISION_API_KEY=os.environ.get("GOOGLE_VISION_API_KEY", ""),
        OCR_ACCESS_TOKEN=os.environ.get("OCR_ACCESS_TOKEN", ""),
        OCR_TIMEOUT_SECONDS=float(os.environ.get("OCR_TIMEOUT_SECONDS", "25")),
        MAX_UPLOAD_MB=int(os.environ.get("MAX_UPLOAD_MB", "15")),
        RATE_LIMIT_PER_MINUTE=int(os.environ.get("RATE_LIMIT_PER_MINUTE", "20")),
        DAILY_OCR_LIMIT=int(os.environ.get("DAILY_OCR_LIMIT", "500")),
        MAX_PDF_OCR_PAGES=int(os.environ.get("MAX_PDF_OCR_PAGES", "3")),
        TRUSTED_CLIENT_IP_HEADER=os.environ.get("TRUSTED_CLIENT_IP_HEADER", ""),
    )
    if config:
        app.config.update(config)
    app.config["MAX_CONTENT_LENGTH"] = app.config["MAX_UPLOAD_MB"] * 1024 * 1024

    provider = resolve_provider(app.config)
    if app.config["APP_ENV"] == "production":
        missing = []
        if provider is None:
            missing.append("OCR_PROVIDER/OCR credentials")
        if not app.config.get("OCR_ACCESS_TOKEN"):
            missing.append("OCR_ACCESS_TOKEN")
        if missing:
            raise RuntimeError(
                "production configuration is incomplete: " + ", ".join(missing)
            )
    app.extensions["zhangdou_ocr_provider"] = provider
    app.extensions["zhangdou_rate_limiter"] = OcrRateLimiter(
        per_minute=app.config["RATE_LIMIT_PER_MINUTE"],
        daily_limit=app.config["DAILY_OCR_LIMIT"],
    )
    app.extensions["zhangdou_ocr_state"] = {
        "status": "configured" if provider and provider.name == "google" else "ready",
        "lastError": "",
    }

    def client_id() -> str:
        header = app.config.get("TRUSTED_CLIENT_IP_HEADER", "")
        if header:
            forwarded = request.headers.get(header, "")
            if forwarded:
                return forwarded.split(",")[0].strip()
        return request.remote_addr or "unknown"

    @app.get("/")
    def index():
        return send_from_directory(root, "index.html")

    @app.get("/<path:filename>")
    def public_file(filename):
        top_level = {
            "app.js",
            "index.html",
            "styles.css",
            "manifest.webmanifest",
            "sw.js",
        }
        if filename in top_level:
            return send_from_directory(root, filename)
        if filename.startswith("js/"):
            return send_from_directory(root / "js", filename.removeprefix("js/"))
        if filename.startswith("icons/"):
            return send_from_directory(root / "icons", filename.removeprefix("icons/"))
        return ("Not found", 404)

    @app.get("/api/health")
    def health():
        current_provider = app.extensions.get("zhangdou_ocr_provider")
        if current_provider is None:
            payload, status = _error(
                "OCR_NOT_CONFIGURED",
                "No OCR provider is configured.",
                200,
            )
            body = payload.get_json()
            body["status"] = "unavailable"
            body["provider"] = ""
            body["version"] = APP_VERSION
            return jsonify(body), status
        state_info = app.extensions["zhangdou_ocr_state"]
        return jsonify(
            {
                "ok": True,
                "status": state_info["status"],
                "provider": current_provider.name,
                "version": APP_VERSION,
                "lastError": state_info.get("lastError", ""),
            }
        )

    @app.post("/api/ocr")
    def recognize():
        current_provider = app.extensions.get("zhangdou_ocr_provider")
        if current_provider is None:
            return _error(
                "OCR_UNAVAILABLE",
                "The OCR service is not configured.",
                503,
                retryable=False,
            )
        expected_token = app.config.get("OCR_ACCESS_TOKEN", "")
        if expected_token and request.headers.get("X-Zhangdou-Token") != expected_token:
            return _error(
                "ACCESS_TOKEN_INVALID",
                "The OCR access token is missing or invalid.",
                401,
            )
        upload = request.files.get("image")
        if upload is None:
            return _error("IMAGE_REQUIRED", "Choose an image to recognize.", 400)
        suffix = Path(upload.filename or "").suffix.lower()
        if suffix not in ALLOWED_IMAGE_EXTENSIONS:
            return _error(
                "IMAGE_TYPE_UNSUPPORTED",
                "Use a PNG, JPG, HEIC, HEIF, or WebP image.",
                415,
            )
        image = upload.read()
        if not image:
            return _error("IMAGE_EMPTY", "The uploaded image is empty.", 400)
        image_hash = hashlib.sha256(image).hexdigest()[:16]
        try:
            image, content_type = normalize_for_ocr(image)
        except ImagePreprocessError as exc:
            return _error(exc.code, str(exc), 422)
        limiter = app.extensions["zhangdou_rate_limiter"]
        allowed, limit_code = limiter.allow(client_id())
        if not allowed:
            return _error(
                limit_code,
                "The OCR request limit has been reached. Try again later.",
                429,
                retryable=True,
            )
        try:
            result = current_provider.recognize(
                image,
                content_type,
                SUPPORTED_LANGUAGES,
            )
        except OcrProviderError as exc:
            app.extensions["zhangdou_ocr_state"] = {
                "status": "unavailable",
                "lastError": exc.code,
            }
            return _error(exc.code, str(exc), 502, retryable=exc.retryable)
        except Exception:
            app.logger.exception("Unhandled OCR provider failure")
            return _error(
                "OCR_INTERNAL_ERROR",
                "The OCR service failed unexpectedly.",
                500,
                retryable=True,
            )
        app.extensions["zhangdou_ocr_state"] = {
            "status": "ready",
            "lastError": "",
        }
        transactions = parse_transactions(
            result.text,
            datetime.now(timezone(timedelta(hours=8))),
            "screenshot",
        )
        transactions = [
            replace(row, import_key=f"{image_hash}|{index}")
            for index, row in enumerate(transactions)
        ]
        return jsonify(
            {
                "ok": True,
                **result.to_dict(),
                "transactions": [row.to_dict() for row in transactions],
            }
        )

    @app.post("/api/bill/extract")
    def extract_bill():
        expected_token = app.config.get("OCR_ACCESS_TOKEN", "")
        if expected_token and request.headers.get("X-Zhangdou-Token") != expected_token:
            return _error(
                "ACCESS_TOKEN_INVALID",
                "The OCR access token is missing or invalid.",
                401,
            )
        upload = request.files.get("bill")
        if upload is None:
            return _error("BILL_REQUIRED", "Choose a bill file to import.", 400)
        content = upload.read()
        if not content:
            return _error("BILL_EMPTY", "The uploaded bill is empty.", 400)
        content_hash = hashlib.sha256(content).hexdigest()[:16]
        filename = upload.filename or "bill"
        try:
            text = extract_bill_bytes(filename, content)
        except BillExtractionError as exc:
            status = 415 if exc.code == "BILL_TYPE_UNSUPPORTED" else 422
            return _error(exc.code, str(exc), status)
        if filename.lower().endswith(".pdf") and not text.strip():
            current_provider = app.extensions.get("zhangdou_ocr_provider")
            if current_provider is None:
                return _error(
                    "OCR_UNAVAILABLE",
                    "Scanned PDFs require an OCR provider.",
                    503,
                )
            limiter = app.extensions["zhangdou_rate_limiter"]
            allowed, limit_code = limiter.allow(client_id())
            if not allowed:
                return _error(
                    limit_code,
                    "The OCR request limit has been reached. Try again later.",
                    429,
                    retryable=True,
                )
            try:
                page_texts = []
                for page_image in extract_pdf_page_images(
                    content,
                    max_pages=app.config.get("MAX_PDF_OCR_PAGES", 3),
                ):
                    normalized, content_type = normalize_for_ocr(page_image)
                    result = current_provider.recognize(
                        normalized,
                        content_type,
                        SUPPORTED_LANGUAGES,
                    )
                    page_texts.append(result.text)
                text = "\n\n".join(page_texts).strip()
            except (BillExtractionError, ImagePreprocessError) as exc:
                return _error(exc.code, str(exc), 422)
            except OcrProviderError as exc:
                app.extensions["zhangdou_ocr_state"] = {
                    "status": "unavailable",
                    "lastError": exc.code,
                }
                return _error(exc.code, str(exc), 502, retryable=exc.retryable)
        now = datetime.now(timezone(timedelta(hours=8)))
        rows = parse_bill_transactions(text, now, filename)
        if not rows and not filename.lower().endswith(".csv"):
            rows = parse_transactions(text, now, "bill")
        rows = [
            replace(row, import_key=f"{content_hash}|{index}")
            for index, row in enumerate(rows)
        ]
        return jsonify(
            {
                "ok": True,
                "text": text,
                "transactions": [row.to_dict() for row in rows],
            }
        )

    @app.errorhandler(413)
    def upload_too_large(_error_value):
        return _error(
            "IMAGE_TOO_LARGE",
            f"The image exceeds {app.config['MAX_UPLOAD_MB']} MB.",
            413,
        )

    @app.after_request
    def security_headers(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; "
            "script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; "
            "img-src 'self' blob: data:; "
            "connect-src 'self'; "
            "worker-src 'self' blob:; "
            "manifest-src 'self'; "
            "base-uri 'none'; "
            "frame-ancestors 'none'"
        )
        if request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        else:
            response.headers.setdefault("Cache-Control", "no-cache")
        return response

    return app


if __name__ == "__main__":
    create_app().run(
        host=os.environ.get("HOST", "0.0.0.0"),
        port=int(os.environ.get("PORT", "8765")),
        debug=os.environ.get("FLASK_DEBUG") == "1",
    )
