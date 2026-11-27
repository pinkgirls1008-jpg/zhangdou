from io import BytesIO
import unittest

from PIL import Image
from pillow_heif import register_heif_opener

from server.image_preprocessor import ImagePreprocessError, normalize_for_ocr

register_heif_opener()


def image_bytes(size=(1200, 900), color="white", format_name="PNG") -> bytes:
    buffer = BytesIO()
    Image.new("RGB", size, color).save(buffer, format=format_name)
    return buffer.getvalue()


class ImagePreprocessorTest(unittest.TestCase):
    def test_converts_image_to_jpeg(self):
        normalized, mime_type = normalize_for_ocr(image_bytes())

        self.assertEqual(mime_type, "image/jpeg")
        self.assertEqual(Image.open(BytesIO(normalized)).format, "JPEG")

    def test_downscales_large_screenshot(self):
        normalized, _ = normalize_for_ocr(image_bytes((4200, 1800)))

        with Image.open(BytesIO(normalized)) as image:
            self.assertLessEqual(max(image.size), 3000)

    def test_converts_iphone_heic_to_jpeg(self):
        source = image_bytes((640, 480), format_name="HEIF")

        normalized, mime_type = normalize_for_ocr(source)

        self.assertEqual(mime_type, "image/jpeg")
        self.assertEqual(Image.open(BytesIO(normalized)).format, "JPEG")

    def test_rejects_corrupt_image(self):
        with self.assertRaises(ImagePreprocessError) as caught:
            normalize_for_ocr(b"not an image")

        self.assertEqual(caught.exception.code, "IMAGE_DECODE_FAILED")


if __name__ == "__main__":
    unittest.main()
