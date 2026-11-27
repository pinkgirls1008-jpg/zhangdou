from __future__ import annotations

from io import BytesIO
from pathlib import Path
import json

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright


BASE_URL = "http://127.0.0.1:8765"
OUTPUT_DIR = Path(__file__).resolve().parents[2] / "tmp" / "e2e"


def receipt_png() -> bytes:
    image = Image.new("RGB", (900, 520), "white")
    draw = ImageDraw.Draw(image)
    draw.text((42, 45), "PAYMENT SUCCESS", fill="black")
    draw.text((42, 105), "HK$36.80", fill="black")
    draw.text((42, 165), "2026-11-18 21:18", fill="black")
    draw.text((42, 225), "TamJai Mixian", fill="black")
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def long_statement_png() -> bytes:
    image = Image.new("RGB", (1080, 1500), "white")
    draw = ImageDraw.Draw(image)
    font_path = Path("C:/Windows/Fonts/msyh.ttc")
    font = (
        ImageFont.truetype(str(font_path), 44)
        if font_path.exists()
        else ImageFont.load_default()
    )
    lines = [
        "微信支付账单",
        "谭仔米线",
        "-HK$36.80",
        "11月18日 21:18",
        "港铁",
        "-HK$9.60",
        "11月18日 13:02",
        "惠康超市",
        "-HK$128.40",
        "11月17日 19:20",
    ]
    for index, text in enumerate(lines):
        draw.text((70, 60 + index * 120), text, font=font, fill="black")
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def run() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    console_errors: list[str] = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            channel="msedge",
            headless=True,
        )
        context = browser.new_context(
            viewport={"width": 390, "height": 844},
            device_scale_factor=2,
            is_mobile=True,
            has_touch=True,
            locale="zh-HK",
        )
        page = context.new_page()
        page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
        page.goto(BASE_URL, wait_until="networkidle")
        page.screenshot(path=str(OUTPUT_DIR / "onboarding.png"), full_page=True)

        page.locator("[data-language='zh']").first.click()
        page.locator("#setupBudget").fill("3000")
        page.locator("#finishSetup").click()
        page.locator("#appShell").wait_for(state="visible")
        page.locator("#topbarOcrStatus").filter(has_text="识图服务已就绪").wait_for()
        page.screenshot(path=str(OUTPUT_DIR / "home-empty.png"), full_page=True)

        page.locator("[data-view='entryView']").click()
        page.locator("#amountInput").fill("1200")
        page.locator("#categoryInput").fill("住宿")
        page.locator("#channelInput").select_option("offline")
        page.locator("#noteInput").fill("宿舍租金")
        page.locator("#saveTransaction").click()
        page.locator("#budgetAlert").wait_for(state="visible")
        page.locator("#dismissBudgetAlert").click()

        page.locator("[data-view='entryView']").click()
        page.locator("#amountInput").fill("420")
        page.locator("#categoryInput").fill("买衣服")
        page.locator("#channelInput").select_option("online")
        page.locator("#noteInput").fill("转凉外套")
        page.locator("#saveTransaction").click()
        page.locator("#dismissBudgetAlert").click()
        page.wait_for_timeout(350)
        page.locator("[data-edit-id]").first.click()
        page.locator("#noteInput").fill("宿舍房租")
        page.locator("#saveTransaction").click()
        page.locator("#homeView").wait_for(state="visible")
        assert "宿舍房租" in page.locator("#recentList").inner_text()
        page.screenshot(path=str(OUTPUT_DIR / "home-filled.png"), full_page=True)

        page.locator("[data-view='trendsView']").click()
        page.locator("#spendingPie").wait_for()
        assert page.locator("#spendingPie path, #spendingPie circle").count() >= 1
        assert page.locator("#spendingLine path").count() >= 1
        page.wait_for_timeout(350)
        page.screenshot(path=str(OUTPUT_DIR / "trends.png"), full_page=True)

        page.locator("[data-view='settingsView']").click()
        page.locator("#exchangeRateInput").fill("1.08")
        page.locator("#saveExchangeRate").click()
        page.locator("[data-view='scanView']").click()
        page.locator("#galleryInput").set_input_files(
            {
                "name": "receipt.png",
                "mimeType": "image/png",
                "buffer": receipt_png(),
            }
        )
        page.locator("#recognizeButton").click()
        page.locator("#ocrReviewPanel").wait_for(state="visible")
        assert page.locator("#ocrCandidates [data-candidate-index]").count() == 1
        page.screenshot(path=str(OUTPUT_DIR / "ocr-review.png"), full_page=True)
        page.locator("#importOcrButton").click()
        page.locator("#homeView").wait_for(state="visible")

        page.locator("[data-view='scanView']").click()
        page.locator("#galleryInput").set_input_files(
            {
                "name": "long-statement.png",
                "mimeType": "image/png",
                "buffer": long_statement_png(),
            }
        )
        page.locator("#recognizeButton").click()
        page.locator("#ocrReviewPanel").wait_for(state="visible")
        assert page.locator("#ocrCandidates [data-candidate-index]").count() == 3
        page.screenshot(path=str(OUTPUT_DIR / "long-ocr-review.png"), full_page=True)
        page.locator("#importOcrButton").click()
        page.locator("#homeView").wait_for(state="visible")
        assert page.locator("#recentList .transaction-row").count() >= 5

        page.locator("[data-view='scanView']").click()
        wechat_csv = (
            "交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态\n"
            "2026-11-18 12:30,商户消费,谭仔米线,午餐,支出,¥36.80,零钱,支付成功\n"
            "2026-11-18 14:10,转账,朋友转账,生活费,收入,¥100.00,零钱,已存入零钱\n"
            "2026-11-18 15:20,零钱提现,零钱提现,提现,不计收支,¥200.00,零钱,提现成功\n"
            "2026-11-18 18:22,商户消费,港铁,交通,支出,¥9.60,零钱,支付成功\n"
        ).encode("utf-8-sig")
        page.locator("#billInput").set_input_files(
            {
                "name": "wechat.csv",
                "mimeType": "text/csv",
                "buffer": wechat_csv,
            }
        )
        page.locator("#billReviewPanel").wait_for(state="visible")
        assert page.locator("#billCandidates [data-candidate-index]").count() == 2
        page.locator("#importBillButton").click()
        page.locator("#homeView").wait_for(state="visible")

        page.locator("[data-view='settingsView']").click()
        food_name = page.locator("[data-category-name='food']")
        food_name.fill("餐饮")
        page.locator("[data-rename-category='food']").click()
        assert page.locator("[data-category-name='food']").input_value() == "餐饮"
        page.locator("#languageSettings [data-language='en']").click()
        page.locator("[data-view='homeView']").click()
        assert page.locator("[data-view='homeView'] small").inner_text() == "Overview"
        assert "Food" in page.locator("#categoryCards").inner_text()
        assert "month 11" in page.locator("#adviceList").inner_text().lower()
        assert page.locator("#topbarOcrStatus").inner_text() == "OCR service is ready"
        assert page.evaluate(
            "async () => Boolean((await navigator.serviceWorker.ready).active)"
        )
        page.wait_for_timeout(350)
        page.screenshot(path=str(OUTPUT_DIR / "home-en.png"), full_page=True)

        page.set_viewport_size({"width": 360, "height": 800})
        page.reload(wait_until="networkidle")
        page.locator("#appShell").wait_for(state="visible")
        page.wait_for_timeout(250)
        narrow_overflow = page.evaluate(
            "() => document.documentElement.scrollWidth > window.innerWidth"
        )
        assert not narrow_overflow, "The app has horizontal overflow at 360px."
        page.screenshot(path=str(OUTPUT_DIR / "home-360.png"), full_page=True)

        overflow = page.evaluate(
            "() => document.documentElement.scrollWidth > window.innerWidth"
        )
        assert not overflow, "The app has horizontal overflow at 390px."
        assert not console_errors, f"Console errors: {json.dumps(console_errors, ensure_ascii=False)}"
        browser.close()
        print(f"E2E PASS; screenshots saved to {OUTPUT_DIR}")


if __name__ == "__main__":
    run()
