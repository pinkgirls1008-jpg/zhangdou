import io
import unittest
from PIL import Image
import fitz

from server.app import create_app


def sample_image() -> io.BytesIO:
    buffer = io.BytesIO()
    Image.new("RGB", (80, 50), "white").save(buffer, format="PNG")
    buffer.seek(0)
    return buffer


class OcrApiTest(unittest.TestCase):
    def setUp(self):
        self.app = create_app({"APP_ENV": "test", "OCR_PROVIDER": "mock"})
        self.app.config.update(TESTING=True)
        self.client = self.app.test_client()

    def test_health_reports_ready_with_test_provider(self):
        response = self.client.get("/api/health")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["status"], "ready")
        self.assertEqual(response.json["provider"], "mock")

    def test_health_reports_unavailable_without_provider(self):
        app = create_app({"APP_ENV": "test", "OCR_PROVIDER": ""})
        client = app.test_client()

        response = client.get("/api/health")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["status"], "unavailable")
        self.assertEqual(response.json["error"]["code"], "OCR_NOT_CONFIGURED")

    def test_ocr_returns_text_and_lines(self):
        response = self.client.post(
            "/api/ocr",
            data={"image": (sample_image(), "receipt.png")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json["ok"])
        self.assertEqual(response.json["provider"], "mock")
        self.assertIn("付款成功", response.json["text"])
        self.assertTrue(response.json["lines"])
        self.assertEqual(len(response.json["transactions"]), 1)
        self.assertEqual(response.json["transactions"][0]["merchant"], "谭仔米线")
        self.assertIsInstance(response.json["durationMs"], int)

    def test_bill_extract_parses_xlsx_wechat_export(self):
        from datetime import datetime

        from openpyxl import Workbook

        workbook = Workbook()
        sheet = workbook.active
        sheet.append([
            "交易时间", "交易类型", "交易对方", "商品", "收/支",
            "金额(元)", "支付方式", "当前状态", "交易单号", "商户单号", "备注",
        ])
        sheet.append([
            datetime(2026, 11, 18, 12, 30), "商户消费", "谭仔米线", "午餐", "支出",
            36.80, "零钱", "支付成功", "1", "2", "",
        ])
        sheet.append([
            datetime(2026, 11, 18, 14, 10), "转账", "朋友转账", "生活费", "收入",
            100.00, "零钱", "已存入零钱", "3", "4", "",
        ])
        sheet.append([
            datetime(2026, 11, 18, 18, 22), "商户消费", "港铁", "交通", "支出",
            9.60, "零钱", "支付成功", "5", "6", "",
        ])
        output = io.BytesIO()
        workbook.save(output)
        output.seek(0)

        response = self.client.post(
            "/api/bill/extract",
            data={"bill": (output, "wechat.xlsx")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json["ok"])
        transactions = response.json["transactions"]
        self.assertEqual([row["amount"] for row in transactions], [36.8, 9.6])
        self.assertEqual([row["merchant"] for row in transactions], ["谭仔米线", "港铁"])
        self.assertTrue(transactions[0]["importKey"])

    def test_ocr_import_key_is_stable_across_identical_uploads(self):
        first = self.client.post(
            "/api/ocr",
            data={"image": (sample_image(), "receipt.png")},
            content_type="multipart/form-data",
        )
        second = self.client.post(
            "/api/ocr",
            data={"image": (sample_image(), "receipt.png")},
            content_type="multipart/form-data",
        )

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        first_key = first.json["transactions"][0]["importKey"]
        second_key = second.json["transactions"][0]["importKey"]
        self.assertTrue(first_key)
        self.assertEqual(first_key, second_key)

    def test_ocr_returns_structured_error_when_provider_missing(self):
        app = create_app({"APP_ENV": "test", "OCR_PROVIDER": ""})
        client = app.test_client()

        response = client.post(
            "/api/ocr",
            data={"image": (sample_image(), "receipt.png")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json["error"]["code"], "OCR_UNAVAILABLE")

    def test_ocr_rejects_missing_image(self):
        response = self.client.post("/api/ocr", data={})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json["error"]["code"], "IMAGE_REQUIRED")

    def test_ocr_rejects_non_image_content(self):
        response = self.client.post(
            "/api/ocr",
            data={"image": (io.BytesIO(b"not an image"), "notes.txt")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 415)
        self.assertEqual(response.json["error"]["code"], "IMAGE_TYPE_UNSUPPORTED")

    def test_ocr_requires_token_when_configured(self):
        app = create_app(
            {
                "APP_ENV": "test",
                "OCR_PROVIDER": "mock",
                "OCR_ACCESS_TOKEN": "beta-token",
            }
        )
        client = app.test_client()

        response = client.post(
            "/api/ocr",
            data={"image": (sample_image(), "receipt.png")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json["error"]["code"], "ACCESS_TOKEN_INVALID")

    def test_bill_endpoint_returns_parsed_candidates(self):
        source = (
            "交易时间,交易类型,交易对方,金额\n"
            "2026-11-18 12:30,商户消费,谭仔米线,36.80\n"
            "2026-11-18 18:22,商户消费,港铁,9.60\n"
        ).encode("utf-8")

        response = self.client.post(
            "/api/bill/extract",
            data={"bill": (io.BytesIO(source), "wechat.csv")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json["transactions"]), 2)
        self.assertEqual(response.json["transactions"][0]["amount"], 36.8)

    def test_bill_endpoint_rejects_unsupported_file(self):
        response = self.client.post(
            "/api/bill/extract",
            data={"bill": (io.BytesIO(b"data"), "bill.xls")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 415)
        self.assertEqual(response.json["error"]["code"], "BILL_TYPE_UNSUPPORTED")

    def test_bill_endpoint_rejects_corrupt_xlsx(self):
        response = self.client.post(
            "/api/bill/extract",
            data={"bill": (io.BytesIO(b"data"), "bill.xlsx")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json["error"]["code"], "BILL_XLSX_INVALID")

    def test_csv_with_long_preamble_never_falls_back_to_importing_income(self):
        preamble = "\n".join(f"账单说明第 {index} 行" for index in range(17))
        source = (
            f"{preamble}\n"
            "交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态\n"
            "2026-11-18 12:30,商户消费,谭仔米线,午餐,支出,¥36.80,零钱,支付成功\n"
            "2026-11-18 14:10,转账,朋友转账,生活费,收入,¥100.00,零钱,已存入零钱\n"
            "2026-11-18 18:22,商户消费,港铁,交通,支出,¥9.60,零钱,支付成功\n"
        ).encode("utf-8-sig")

        response = self.client.post(
            "/api/bill/extract",
            data={"bill": (io.BytesIO(source), "wechat.csv")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [row["amount"] for row in response.json["transactions"]],
            [36.8, 9.6],
        )

    def test_ocr_rate_limit_returns_structured_error(self):
        app = create_app(
            {
                "APP_ENV": "test",
                "OCR_PROVIDER": "mock",
                "RATE_LIMIT_PER_MINUTE": 1,
                "DAILY_OCR_LIMIT": 10,
            }
        )
        client = app.test_client()
        first = client.post(
            "/api/ocr",
            data={"image": (sample_image(), "receipt.png")},
            content_type="multipart/form-data",
        )
        second = client.post(
            "/api/ocr",
            data={"image": (sample_image(), "receipt.png")},
            content_type="multipart/form-data",
        )

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 429)
        self.assertEqual(second.json["error"]["code"], "OCR_RATE_LIMITED")
        self.assertTrue(second.json["error"]["retryable"])

    def test_invalid_upload_does_not_consume_rate_limit(self):
        app = create_app(
            {
                "APP_ENV": "test",
                "OCR_PROVIDER": "mock",
                "RATE_LIMIT_PER_MINUTE": 1,
                "DAILY_OCR_LIMIT": 10,
            }
        )
        client = app.test_client()
        invalid = client.post(
            "/api/ocr",
            data={"image": (io.BytesIO(b"not image"), "notes.txt")},
            content_type="multipart/form-data",
        )
        valid = client.post(
            "/api/ocr",
            data={"image": (sample_image(), "receipt.png")},
            content_type="multipart/form-data",
        )

        self.assertEqual(invalid.status_code, 415)
        self.assertEqual(valid.status_code, 200)

    def test_cloud_health_starts_as_configured_not_ready(self):
        app = create_app(
            {
                "APP_ENV": "test",
                "OCR_PROVIDER": "google",
                "GOOGLE_VISION_API_KEY": "configured-key",
            }
        )
        client = app.test_client()

        response = client.get("/api/health")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["status"], "configured")

    def test_scanned_pdf_is_rendered_then_recognized(self):
        page_image = io.BytesIO()
        Image.new("RGB", (600, 400), "white").save(page_image, format="PNG")
        document = fitz.open()
        page = document.new_page()
        page.insert_image(page.rect, stream=page_image.getvalue())
        output = io.BytesIO()
        document.save(output)
        document.close()

        response = self.client.post(
            "/api/bill/extract",
            data={"bill": (io.BytesIO(output.getvalue()), "scanned.pdf")},
            content_type="multipart/form-data",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json["transactions"]), 1)
        self.assertEqual(response.json["transactions"][0]["source"], "bill")


if __name__ == "__main__":
    unittest.main()
