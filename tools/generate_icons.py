from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
ICONS = ROOT / "icons"


def make_icon(size: int) -> Image.Image:
    scale = 3
    canvas = Image.new("RGB", (size * scale, size * scale), "#f3f4ee")
    draw = ImageDraw.Draw(canvas)
    left = int(size * scale * 0.18)
    top = int(size * scale * 0.16)
    right = int(size * scale * 0.82)
    bottom = int(size * scale * 0.84)
    radius = int(size * scale * 0.19)
    draw.rounded_rectangle(
        (left, top, right, bottom),
        radius=radius,
        fill="#12664f",
    )
    cx = size * scale // 2
    draw.ellipse(
        (cx - int(size * scale * 0.13), top + int(size * scale * 0.18),
         cx - int(size * scale * 0.03), bottom - int(size * scale * 0.21)),
        fill="#dff4c1",
    )
    draw.ellipse(
        (cx - int(size * scale * 0.05), top + int(size * scale * 0.13),
         cx + int(size * scale * 0.05), bottom - int(size * scale * 0.17)),
        fill="#f8d87c",
    )
    draw.ellipse(
        (cx + int(size * scale * 0.04), top + int(size * scale * 0.19),
         cx + int(size * scale * 0.14), bottom - int(size * scale * 0.19)),
        fill="#f1a675",
    )
    draw.arc(
        (int(size * scale * 0.31), int(size * scale * 0.45),
         int(size * scale * 0.69), int(size * scale * 0.72)),
        start=18,
        end=162,
        fill="#fffef9",
        width=int(size * scale * 0.045),
    )
    return canvas.resize((size, size), Image.Resampling.LANCZOS)


for icon_size in (180, 192, 512):
    make_icon(icon_size).save(ICONS / f"icon-{icon_size}.png", optimize=True)
