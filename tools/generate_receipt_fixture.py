from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "tmp" / "fixtures"
FONT_PATH = Path("C:/Windows/Fonts/msyh.ttc")


def font(size: int):
    if FONT_PATH.exists():
        return ImageFont.truetype(str(FONT_PATH), size)
    return ImageFont.load_default()


image = Image.new("RGB", (1080, 760), "#ffffff")
draw = ImageDraw.Draw(image)
draw.text((70, 58), "微信支付", font=font(48), fill="#111111")
draw.text((70, 150), "付款成功", font=font(44), fill="#111111")
draw.text((70, 250), "HK$36.80", font=font(76), fill="#111111")
draw.text((70, 370), "2026年11月18日 21:18", font=font(38), fill="#333333")
draw.text((70, 455), "谭仔米线", font=font(48), fill="#111111")
draw.text((70, 555), "支付方式 港币钱包", font=font(32), fill="#555555")
draw.line((70, 635, 1010, 635), fill="#dddddd", width=2)
draw.text((70, 670), "WeChat Pay · Payment complete", font=font(28), fill="#777777")
OUTPUT.mkdir(parents=True, exist_ok=True)
image.save(OUTPUT / "zhangdou-ocr-fixture.png")
