from io import BytesIO
import unittest

import fitz
from PIL import Image

from server.bill_extractor import (
    BillExtractionError,
    extract_bill_bytes,
    extract_pdf_page_images,
)


class BillExtractorTest(unittest.TestCase):
    def test_extracts_bom_prefixed_utf8_csv(self):
        source = (
            "\ufeff交易时间,交易类型,交易对方,金额\n"
            "2026-11-18 12:30,商户消费,谭仔米线,36.80\n"
        ).encode("utf-8")

        text = extract_bill_bytes("wechat.csv", source)

        self.assertIn("谭仔米线", text)
        self.assertIn("36.80", text)

    def test_extracts_tab_separated_octopus_text(self):
        source = "日期\t交易\t金额\n2026/11/17\t港铁\t9.6\n".encode("utf-8")

        text = extract_bill_bytes("octopus.txt", source)

        self.assertIn("港铁", text)

    def test_extracts_text_from_pdf(self):
        document = fitz.open()
        page = document.new_page()
        page.insert_text((72, 72), "Octopus HK$18.50 2026-11-16")
        output = BytesIO()
        document.save(output)
        document.close()

        text = extract_bill_bytes("octopus.pdf", output.getvalue())

        self.assertIn("Octopus", text)
        self.assertIn("18.50", text)

    def test_rejects_unsupported_file(self):
        with self.assertRaises(BillExtractionError) as caught:
            extract_bill_bytes("statement.xls", b"data")

        self.assertEqual(caught.exception.code, "BILL_TYPE_UNSUPPORTED")

    def test_extracts_xlsx_bill(self):
        from datetime import datetime

        from openpyxl import Workbook

        workbook = Workbook()
        sheet = workbook.active
        sheet.append(["交易时间", "交易类型", "交易对方", "收/支", "金额(元)"])
        sheet.append([datetime(2026, 11, 18, 12, 30), "商户消费", "谭仔米线", "支出", 36.80])
        output = BytesIO()
        workbook.save(output)

        text = extract_bill_bytes("wechat.xlsx", output.getvalue())

        self.assertIn("2026-11-18 12:30:00", text)
        self.assertIn("谭仔米线", text)
        self.assertIn("36.8", text)

    def test_rejects_corrupt_pdf(self):
        with self.assertRaises(BillExtractionError) as caught:
            extract_bill_bytes("broken.pdf", b"not a pdf")

        self.assertEqual(caught.exception.code, "BILL_PDF_INVALID")

    def test_empty_text_pdf_returns_no_text(self):
        document = fitz.open()
        document.new_page()
        output = BytesIO()
        document.save(output)
        document.close()

        text = extract_bill_bytes("scan.pdf", output.getvalue())

        self.assertEqual(text, "")

    def test_renders_scanned_pdf_pages_for_ocr(self):
        page_image = BytesIO()
        Image.new("RGB", (600, 400), "white").save(page_image, format="PNG")
        document = fitz.open()
        page = document.new_page()
        page.insert_image(page.rect, stream=page_image.getvalue())
        output = BytesIO()
        document.save(output)
        document.close()

        images = extract_pdf_page_images(output.getvalue(), max_pages=2)

        self.assertEqual(len(images), 1)
        self.assertTrue(images[0].startswith(b"\x89PNG"))


if __name__ == "__main__":
    unittest.main()
