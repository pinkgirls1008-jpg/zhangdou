from __future__ import annotations

from io import BytesIO
from pathlib import Path

import fitz
from fitz import Matrix
from charset_normalizer import from_bytes


class BillExtractionError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def _decode_text(content: bytes) -> str:
    if content.startswith(b"\xef\xbb\xbf"):
        return content.decode("utf-8-sig")
    try:
        return content.decode("utf-8")
    except UnicodeDecodeError:
        best = from_bytes(content).best()
        if best is None:
            raise BillExtractionError(
                "BILL_ENCODING_UNSUPPORTED",
                "The bill encoding could not be detected.",
            )
        return str(best)


def _extract_pdf(content: bytes) -> str:
    try:
        document = fitz.open(stream=content, filetype="pdf")
    except Exception as exc:
        raise BillExtractionError(
            "BILL_PDF_INVALID",
            "The PDF bill could not be opened.",
        ) from exc
    try:
        if document.needs_pass:
            raise BillExtractionError(
                "BILL_PDF_ENCRYPTED",
                "Password-protected PDF bills are not supported.",
            )
        pages = [page.get_text("text") for page in document]
        return "\n".join(pages).strip()
    finally:
        document.close()


def extract_pdf_page_images(content: bytes, max_pages: int = 3) -> list[bytes]:
    try:
        document = fitz.open(stream=content, filetype="pdf")
    except Exception as exc:
        raise BillExtractionError(
            "BILL_PDF_INVALID",
            "The PDF bill could not be opened.",
        ) from exc
    try:
        if document.needs_pass:
            raise BillExtractionError(
                "BILL_PDF_ENCRYPTED",
                "Password-protected PDF bills are not supported.",
            )
        images = []
        for page in list(document)[:max(1, max_pages)]:
            pixmap = page.get_pixmap(matrix=Matrix(2, 2), alpha=False)
            images.append(pixmap.tobytes("png"))
        return images
    finally:
        document.close()


def _extract_xlsx(content: bytes) -> str:
    try:
        from openpyxl import load_workbook
    except ImportError as exc:
        raise BillExtractionError(
            "BILL_XLSX_UNSUPPORTED",
            "Excel support is not installed in this environment.",
        ) from exc
    try:
        workbook = load_workbook(BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise BillExtractionError(
            "BILL_XLSX_INVALID",
            "The Excel bill could not be opened.",
        ) from exc
    try:
        lines: list[str] = []
        for worksheet in workbook.worksheets:
            for row in worksheet.iter_rows(values_only=True):
                cells = ["" if cell is None else str(cell) for cell in row]
                while cells and cells[-1] == "":
                    cells.pop()
                if cells:
                    lines.append("\t".join(cells))
        return "\n".join(lines)
    finally:
        workbook.close()


def extract_bill_bytes(filename: str, content: bytes) -> str:
    suffix = Path(filename or "").suffix.lower()
    if suffix in {".csv", ".txt"}:
        return _decode_text(content).replace("\x00", "").strip()
    if suffix == ".pdf":
        return _extract_pdf(content)
    if suffix == ".xlsx":
        return _extract_xlsx(content)
    raise BillExtractionError(
        "BILL_TYPE_UNSUPPORTED",
        "Use a CSV, TXT, PDF, or Excel (.xlsx) bill.",
    )
