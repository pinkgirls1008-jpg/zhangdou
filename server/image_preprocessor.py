from __future__ import annotations

from io import BytesIO

from PIL import Image, ImageOps

try:
    from pillow_heif import register_heif_opener

    register_heif_opener()
except ImportError:
    pass


class ImagePreprocessError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def normalize_for_ocr(image_bytes: bytes) -> tuple[bytes, str]:
    try:
        image = Image.open(BytesIO(image_bytes))
        image = ImageOps.exif_transpose(image)
        image.load()
    except Exception as exc:
        raise ImagePreprocessError(
            "IMAGE_DECODE_FAILED",
            "The uploaded image could not be decoded.",
        ) from exc

    if image.mode not in ("RGB", "L"):
        background = Image.new("RGB", image.size, "white")
        if "A" in image.getbands():
            background.paste(image.convert("RGBA"), mask=image.convert("RGBA").getchannel("A"))
            image = background
        else:
            image = image.convert("RGB")
    if image.mode == "L":
        image = image.convert("RGB")

    width, height = image.size
    largest = max(width, height)
    if largest > 3000:
        scale = 3000 / largest
        image = image.resize(
            (max(1, round(width * scale)), max(1, round(height * scale))),
            Image.Resampling.LANCZOS,
        )

    output = BytesIO()
    image.save(output, format="JPEG", quality=92, optimize=True)
    return output.getvalue(), "image/jpeg"
