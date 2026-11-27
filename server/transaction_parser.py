from __future__ import annotations

import csv
from dataclasses import dataclass, asdict
from datetime import datetime, timedelta, timezone
from io import StringIO
from pathlib import Path
import re


DATE_PATTERNS = [
    re.compile(r"(?P<y>\d{4})年(?P<m>\d{1,2})月(?P<d>\d{1,2})日\s*(?P<h>\d{1,2}):(?P<n>\d{2})"),
    re.compile(r"(?P<y>\d{4})[-/](?P<m>\d{1,2})[-/](?P<d>\d{1,2})\s*(?P<h>\d{1,2}):(?P<n>\d{2})"),
    re.compile(r"(?P<d>\d{1,2})\.(?P<m>\d{1,2})\.(?P<y>\d{4})(?!\d)"),
    re.compile(r"(?P<y>\d{4})年(?P<m>\d{1,2})月(?P<d>\d{1,2})日"),
    re.compile(r"(?P<y>\d{4})[-/](?P<m>\d{1,2})[-/](?P<d>\d{1,2})"),
]
YEARLESS_DATE_PATTERN = re.compile(
    r"(?<!\d)(?P<m>\d{1,2})月(?P<d>\d{1,2})日\s*(?P<h>\d{1,2}):(?P<n>\d{2})"
)
RELATIVE_DATE_PATTERN = re.compile(
    r"(?P<day>今天|昨天|前天)\s*(?P<h>\d{1,2}):(?P<n>\d{2})"
)
DAY_MONTH_TIME_PATTERN = re.compile(
    r"(?<!\d)(?P<d>\d{1,2})[/-](?P<m>\d{1,2})\s*(?P<h>\d{1,2}):(?P<n>\d{2})(?!\d)"
)
ALL_DATE_PATTERNS = [
    *DATE_PATTERNS,
    YEARLESS_DATE_PATTERN,
    DAY_MONTH_TIME_PATTERN,
    RELATIVE_DATE_PATTERN,
]
TAOBAO_SHOP_PATTERN = re.compile(r"^淘宝(?P<name>.+?)>")
TAOBAO_DAY_MONTH_PATTERN = re.compile(r"^\s*(?P<m>\d{1,2})\.(?P<d>\d{1,2})\s*$")
TAOBAO_MERGED_PATTERN = re.compile(
    r"实付款[¥￥]\s*(?P<amount>\d+\.\d{1,2}?)(?P<m>\d{1,2})\.(?P<d>\d{1,2})(?!\d)"
)
TAOBAO_AMOUNT_PATTERN = re.compile(r"实付款[¥￥]\s*(?P<amount>\d+(?:\.\d{1,2})?)")
TIME_PATTERN = re.compile(r"(?<!\d)(?P<h>\d{1,2}):(?P<n>\d{2})(?::\d{2})?(?!\d)")
AMOUNT_PATTERN = re.compile(
    r"(?<![\w])(?:(?P<prefix>HK\$|HKD|CNY|RMB|¥|￥|\$)\s*)?"
    r"(?P<number>(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)"
    r"\s*(?P<suffix>元|港币|港幣)?(?![\w])",
    re.IGNORECASE,
)
EXCLUDED_AMOUNT_WORDS = (
    "余额",
    "餘額",
    "balance",
    "可用",
    "积分",
    "積分",
    "优惠",
    "優惠",
    "退款",
    "refund",
)
TOTAL_AMOUNT_WORDS = ("合计", "合計", "总计", "總計")
SOURCE_HEADER_WORDS = {
    "付款成功",
    "支付成功",
    "交易成功",
    "消費",
    "消费",
    "收款方",
    "付款方",
    "商户",
    "商戶",
    "订单",
    "訂單",
    "payment success",
    "transaction success",
    "payment complete",
    "merchant",
    "payee",
    "order",
}
CATEGORY_KEYWORDS = {
    "food": [
        "餐", "饭", "飯", "米线", "米線", "咖啡", "奶茶", "早餐", "午餐", "晚餐",
        "外卖", "外賣", "火锅", "火鍋", "麦当劳", "麥當勞", "肯德基", "星巴克",
        "restaurant", "cafe", "coffee", "food", "meal", "lunch", "dinner",
        "mixian", "tamjai", "noodle", "tea", "bakery",
    ],
    "housing": [
        "房租", "租金", "住宿", "酒店", "民宿", "水费", "水費", "电费", "電費",
        "物业", "物業", "hotel", "rent", "housing", "utilities", "airbnb",
    ],
    "commute": [
        "地铁", "地鐵", "港铁", "港鐵", "公交", "巴士", "打车", "打車", "滴滴",
        "uber", "taxi", "metro", "mtr", "octopus", "transport", "交通",
    ],
    "clothing": [
        "衣", "裤", "褲", "裙", "鞋", "服饰", "服飾", "优衣库", "優衣庫",
        "帽", "袜", "襪", "外套", "t恤", "clothing", "shirt", "shoes", "dress",
        "jacket", "uniqlo",
    ],
    "daily": [
        "超市", "日用", "洗护", "洗護", "纸巾", "紙巾", "清洁", "清潔", "药",
        "藥", "便利店", "惠康", "百佳", "屈臣氏", "万宁", "萬寧", "supermarket",
        "daily", "grocery", "convenience", "pharmacy",
    ],
}
ONLINE_KEYWORDS = [
    "淘宝", "淘寶", "天猫", "天貓", "京东", "京東", "拼多多", "网购", "網購",
    "线上", "線上", "online", "order", "purchase", "shopee", "amazon",
]
REFERENCE_LINE_WORDS = (
    "ref",
    "txnc",
    "txn",
    "otno",
    "invoice",
    "receipt no",
    "transaction id",
    "order no",
    "operator",
)
TOTAL_LINE_WORDS = (
    "grand total",
    "total amount",
    "amount due",
    "balance due",
    "total due",
    "amount paid",
    "total",
    "合计",
    "合計",
    "总计",
    "總計",
    "实付",
    "實付",
    "应付",
    "應付",
)


@dataclass(frozen=True)
class ParsedTransaction:
    amount: float
    occurred_at: datetime
    merchant: str
    category_hint: str
    source: str
    source_app: str
    currency: str
    confidence: float
    raw_text: str
    channel_hint: str = "offline"
    import_key: str = ""

    def to_dict(self) -> dict:
        payload = asdict(self)
        payload.pop("occurred_at", None)
        payload["occurredAt"] = self.occurred_at.isoformat()
        payload["categoryHint"] = payload.pop("category_hint")
        payload["sourceApp"] = payload.pop("source_app")
        payload["currency"] = payload.get("currency", "HKD")
        payload["channelHint"] = payload.pop("channel_hint")
        payload["rawText"] = payload.pop("raw_text")
        payload["importKey"] = payload.pop("import_key") or ""
        return payload


def _timezone_for(now: datetime | None) -> timezone:
    if now and now.tzinfo:
        return now.tzinfo
    return timezone(timedelta(hours=8))


def _find_datetime(text: str, now: datetime | None = None) -> datetime | None:
    for pattern in DATE_PATTERNS:
        match = pattern.search(text)
        if not match:
            continue
        values = {key: int(value) for key, value in match.groupdict(default="0").items()}
        try:
            hour = values.get("h", 0)
            minute = values.get("n", 0)
            if "h" not in match.groupdict():
                time_match = TIME_PATTERN.search(text)
                if time_match:
                    hour = int(time_match.group("h"))
                    minute = int(time_match.group("n"))
            local = datetime(
                values["y"],
                values["m"],
                values["d"],
                hour,
                minute,
                tzinfo=_timezone_for(now),
            )
            return local
        except ValueError:
            return None
    local_now = (now or datetime.now(_timezone_for(None))).astimezone(_timezone_for(now))
    relative = RELATIVE_DATE_PATTERN.search(text)
    if relative:
        day_offset = {"今天": 0, "昨天": 1, "前天": 2}[relative.group("day")]
        date = (local_now - timedelta(days=day_offset)).date()
        return datetime(
            date.year,
            date.month,
            date.day,
            int(relative.group("h")),
            int(relative.group("n")),
            tzinfo=local_now.tzinfo,
        )
    month_day = YEARLESS_DATE_PATTERN.search(text)
    if month_day:
        candidate = datetime(
            local_now.year,
            int(month_day.group("m")),
            int(month_day.group("d")),
            int(month_day.group("h")),
            int(month_day.group("n")),
            tzinfo=local_now.tzinfo,
        )
        if candidate.date() > (local_now + timedelta(days=1)).date():
            candidate = candidate.replace(year=candidate.year - 1)
        return candidate
    day_month = DAY_MONTH_TIME_PATTERN.search(text)
    if day_month:
        day = int(day_month.group("d"))
        month = int(day_month.group("m"))
        if month > 12 and day <= 12:
            day, month = month, day
        if 1 <= month <= 12 and 1 <= day <= 31:
            try:
                candidate = datetime(
                    local_now.year,
                    month,
                    day,
                    int(day_month.group("h")),
                    int(day_month.group("n")),
                    tzinfo=local_now.tzinfo,
                )
            except ValueError:
                return None
            if candidate.date() > (local_now + timedelta(days=1)).date():
                candidate = candidate.replace(year=candidate.year - 1)
            return candidate
    return None


def _is_reference_line(line: str) -> bool:
    lowered = line.lower()
    return any(term in lowered for term in REFERENCE_LINE_WORDS)


def _amount_candidates(
    lines: list[str],
    include_total_words: bool = False,
) -> list[tuple[float, str]]:
    candidates: list[tuple[float, str]] = []
    for line in lines:
        lowered = line.lower()
        if any(word in lowered for word in EXCLUDED_AMOUNT_WORDS) or _is_reference_line(line):
            continue
        if not include_total_words and any(
            word in lowered for word in TOTAL_AMOUNT_WORDS
        ):
            continue
        date_spans = [
            match.span()
            for pattern in ALL_DATE_PATTERNS
            if (match := pattern.search(line))
        ]
        for match in AMOUNT_PATTERN.finditer(line):
            if any(start <= match.start() and match.end() <= end for start, end in date_spans):
                continue
            prefix = match.group("prefix")
            suffix = match.group("suffix")
            raw_number = match.group("number")
            if not prefix and not suffix and "." not in raw_number:
                # Dates and transaction IDs should not become amounts.
                continue
            try:
                amount = float(raw_number.replace(",", ""))
            except ValueError:
                continue
            if amount > 0:
                candidates.append((amount, line))
    return candidates


def _select_receipt_amount(lines: list[str]) -> tuple[float, str] | None:
    amount_lines = {
        index: _amount_candidates([line])
        for index, line in enumerate(lines)
    }
    for index, line in enumerate(lines):
        normalized = line.lower()
        if "subtotal" in normalized or "sub-total" in normalized:
            continue
        if any(marker in normalized for marker in TOTAL_LINE_WORDS):
            candidates = _amount_candidates([line], include_total_words=True)
            if candidates:
                return candidates[0]
            for following in range(index + 1, min(index + 3, len(lines))):
                candidates = amount_lines[following]
                if candidates:
                    return candidates[0]
    return None


def _source_app(text: str) -> str:
    lowered = text.lower()
    if "支付宝" in text or "alipay" in lowered:
        return "alipay"
    if "八达通" in text or "八達通" in text or "octopus" in lowered:
        return "octopus"
    return "wechat"


def _classify(text: str) -> str:
    lowered = text.lower()
    scores: dict[str, int] = {}
    for category, keywords in CATEGORY_KEYWORDS.items():
        scores[category] = sum(1 for keyword in keywords if keyword.lower() in lowered)
    best_category, best_score = max(scores.items(), key=lambda item: item[1])
    return best_category if best_score else "daily"


def _channel(text: str) -> str:
    lowered = text.lower()
    return "online" if any(keyword.lower() in lowered for keyword in ONLINE_KEYWORDS) else "offline"


def _currency(text: str) -> str:
    if re.search(r"HK\$|HKD|港币|港幣", text, re.IGNORECASE):
        return "HKD"
    if re.search(r"CNY|RMB|人民币|人民幣|¥|￥", text, re.IGNORECASE):
        return "CNY"
    return "HKD"


def _inline_transactions(
    lines: list[str],
    now: datetime,
    default_source: str,
) -> list[ParsedTransaction]:
    rows: list[ParsedTransaction] = []
    for line in lines:
        occurred_at = _find_datetime(line, now)
        amounts = _amount_candidates([line])
        if not occurred_at or not amounts:
            continue
        amount, _amount_line = amounts[0]
        cleaned = line
        for date_pattern in DATE_PATTERNS:
            cleaned = date_pattern.sub(" ", cleaned, count=1)
        cleaned = AMOUNT_PATTERN.sub(" ", cleaned, count=1)
        merchant = re.sub(r"\s+", " ", cleaned).strip(" -|,，\t")
        if not merchant:
            merchant = "未命名消费"
        source_app = _source_app(f"{line}\n{merchant}")
        rows.append(
            ParsedTransaction(
                amount=round(amount, 2),
                occurred_at=occurred_at,
                merchant=merchant[:80],
                category_hint=_classify(f"{merchant}\n{line}"),
                source=default_source,
                source_app=source_app,
                currency=_currency(line),
                confidence=0.9,
                raw_text=line,
                channel_hint=_channel(line),
            )
        )
    return rows


def _date_anchors(lines: list[str], now: datetime) -> list[tuple[int, datetime]]:
    anchors: list[tuple[int, datetime]] = []
    for index, line in enumerate(lines):
        if any(label in line for label in ("导出时间", "匯出時間", "账单周期", "帳單週期", "统计期间", "統計期間")):
            continue
        occurred_at = _find_datetime(line, now)
        if occurred_at:
            anchors.append((index, occurred_at))
    return anchors


def _is_merchant_line(line: str, amount_indexes: set[int], index: int) -> bool:
    stripped = line.strip()
    lowered = stripped.lower()
    if not stripped or index in amount_indexes:
        return False
    if any(pattern.search(stripped) for pattern in ALL_DATE_PATTERNS):
        return False
    if lowered in {word.lower() for word in SOURCE_HEADER_WORDS}:
        return False
    if any(label in lowered for label in ("支付宝", "alipay", "微信", "wechat", "八达通", "八達通", "octopus")):
        return False
    if any(word in lowered for word in EXCLUDED_AMOUNT_WORDS):
        return False
    if any(word in lowered for word in ("支付成功", "付款成功", "交易成功", "payment success", "transaction success")):
        return False
    return True


def _grouped_transactions(
    lines: list[str],
    now: datetime,
    default_source: str,
) -> list[ParsedTransaction]:
    anchors = _date_anchors(lines, now)
    if len(anchors) < 2:
        return []
    amount_candidates: list[tuple[int, float, str]] = []
    for index, line in enumerate(lines):
        candidates = _amount_candidates([line])
        if candidates:
            amount_candidates.append((index, candidates[0][0], line))
    if len(amount_candidates) < 2:
        return []

    amount_indexes = {index for index, _amount, _line in amount_candidates}
    used_amounts: set[int] = set()
    source_app = _source_app("\n".join(lines))
    rows: list[ParsedTransaction] = []
    for position, (date_index, occurred_at) in enumerate(anchors):
        next_date_index = anchors[position + 1][0] if position + 1 < len(anchors) else len(lines)
        available = [
            candidate
            for candidate in amount_candidates
            if candidate[0] not in used_amounts and candidate[0] < next_date_index
        ]
        if not available:
            continue
        amount_index, amount, amount_line = min(
            available,
            key=lambda candidate: abs(candidate[0] - date_index),
        )
        if abs(amount_index - date_index) > 6:
            continue
        used_amounts.add(amount_index)

        merchant_index = None
        previous_date_index = anchors[position - 1][0] if position else -1
        search_ranges = (
            (date_index - 1, date_index - 4, -1),
            (date_index + 1, date_index + 4, 1),
        )
        for start, end, step in search_ranges:
            candidate_indices = range(start, end, step)
            for candidate_index in candidate_indices:
                if not 0 <= candidate_index < len(lines):
                    continue
                if candidate_index in amount_indexes:
                    continue
                if candidate_index <= previous_date_index:
                    continue
                if candidate_index >= next_date_index and position + 1 < len(anchors):
                    continue
                if _is_merchant_line(lines[candidate_index], amount_indexes, candidate_index):
                    merchant_index = candidate_index
                    break
            if merchant_index is not None:
                break
        merchant = lines[merchant_index].strip() if merchant_index is not None else "未命名消费"
        block_start = max(0, min(date_index, amount_index, merchant_index if merchant_index is not None else date_index) - 1)
        block_end = min(
            len(lines),
            max(date_index, amount_index, merchant_index if merchant_index is not None else date_index) + 2,
        )
        block_text = "\n".join(lines[block_start:block_end])
        category = _classify(merchant)
        if category == "daily":
            category = _classify(f"{merchant}\n{block_text}")
        rows.append(
            ParsedTransaction(
                amount=round(amount, 2),
                occurred_at=occurred_at,
                merchant=merchant[:80],
                category_hint=category,
                source=default_source,
                source_app=source_app,
                currency=_currency(f"{block_text}\n{amount_line}"),
                confidence=0.9,
                raw_text=block_text,
                channel_hint=_channel(block_text),
            )
        )
    return rows if len(rows) >= 2 else []


def _merchant(lines: list[str], amount_line: str) -> str:
    rejected = {word.lower() for word in SOURCE_HEADER_WORDS}
    for line in lines:
        stripped = line.strip()
        lowered = stripped.lower()
        if (
            stripped == amount_line.strip()
            or not stripped
            or any(pattern.search(stripped) for pattern in ALL_DATE_PATTERNS)
            or any(label in lowered for label in ("支付宝", "alipay", "微信", "wechat", "八达通", "八達通", "octopus"))
            or lowered in rejected
            or any(word in lowered for word in EXCLUDED_AMOUNT_WORDS)
            or any(word in lowered for word in ("支付成功", "付款成功", "交易成功", "交易金额", "交易金額"))
        ):
            continue
        if AMOUNT_PATTERN.fullmatch(stripped):
            continue
        return stripped[:80]
    return "未命名消费"


def _looks_like_taobao_order_list(text: str) -> bool:
    if "实付款" not in text and "實付款" not in text:
        return False
    return any(
        marker in text
        for marker in (
            "全部订单",
            "待收货",
            "确认收货",
            "已签收",
            "查看物流",
            "延长收货",
            "淘宝",
            "淘寶",
        )
    )


def _taobao_order_date(month: int, day: int, now: datetime) -> datetime | None:
    if not (1 <= month <= 12 and 1 <= day <= 31):
        return None
    return _find_datetime(f"{month}月{day}日 00:00", now)


def _taobao_row(
    amount: float,
    occurred_at: datetime | None,
    shop: str,
    raw_line: str,
    now: datetime,
    default_source: str,
) -> ParsedTransaction:
    merchant = shop or "淘宝订单"
    return ParsedTransaction(
        amount=round(amount, 2),
        occurred_at=occurred_at or now,
        merchant=merchant[:80],
        category_hint=_classify(f"{merchant}\n{raw_line}"),
        source=default_source,
        source_app="taobao",
        currency="CNY",
        confidence=0.8 if occurred_at else 0.6,
        raw_text=raw_line,
        channel_hint="online",
    )


def _taobao_orders(
    lines: list[str],
    now: datetime,
    default_source: str,
) -> list[ParsedTransaction]:
    rows: list[ParsedTransaction] = []
    last_shop = ""
    last_date: datetime | None = None
    for line in lines:
        shop = TAOBAO_SHOP_PATTERN.search(line)
        if shop:
            last_shop = shop.group("name").strip() or "淘宝订单"
            continue
        day_month = TAOBAO_DAY_MONTH_PATTERN.search(line)
        if day_month:
            candidate = _taobao_order_date(
                int(day_month.group("m")), int(day_month.group("d")), now
            )
            if candidate:
                last_date = candidate
            continue
        merged = TAOBAO_MERGED_PATTERN.search(line)
        if merged:
            candidate = _taobao_order_date(
                int(merged.group("m")), int(merged.group("d")), now
            )
            if candidate:
                last_date = candidate
            rows.append(
                _taobao_row(
                    float(merged.group("amount")),
                    last_date,
                    last_shop,
                    line,
                    now,
                    default_source,
                )
            )
            continue
        paid = TAOBAO_AMOUNT_PATTERN.search(line)
        if paid:
            rows.append(
                _taobao_row(
                    float(paid.group("amount")),
                    last_date,
                    last_shop,
                    line,
                    now,
                    default_source,
                )
            )
            continue
    return rows


def parse_transactions(
    text: str,
    now: datetime,
    default_source: str,
) -> list[ParsedTransaction]:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if not lines:
        return []
    if _looks_like_taobao_order_list(text):
        return _taobao_orders(lines, now, default_source)
    inline_rows = _inline_transactions(lines, now, default_source)
    if len(inline_rows) > 1:
        return inline_rows
    grouped_rows = _grouped_transactions(lines, now, default_source)
    if grouped_rows:
        return grouped_rows
    amounts = _amount_candidates(lines)
    if not amounts:
        # A receipt whose only figure sits on a "合计/总计" line is still a receipt.
        amounts = _amount_candidates(lines, include_total_words=True)
        if not amounts:
            return []

    total_amount = _select_receipt_amount(lines)
    if total_amount:
        amount, amount_line = total_amount
    else:
        explicit = [candidate for candidate in amounts if any(
            word in candidate[1] for word in ("消费", "消費", "付款", "支付", "交易金额", "交易金額")
        )]
        amount, amount_line = (explicit or amounts)[0]
    occurred_at = _find_datetime(text, now)
    merchant = _merchant(lines, amount_line)
    source_app = _source_app(text)
    category = _classify(f"{merchant}\n{text}")
    channel = _channel(text)
    currency = _currency(amount_line)
    confidence = 0.94 if occurred_at and merchant != "未命名消费" else 0.68

    return [
        ParsedTransaction(
            amount=round(amount, 2),
            occurred_at=occurred_at or now,
            merchant=merchant,
            category_hint=category,
            source=default_source,
            source_app=source_app,
            currency=currency,
            confidence=confidence,
            raw_text=text,
            channel_hint=channel,
        )
    ]


HEADER_ALIASES = {
    "date": ("交易时间", "交易時間", "交易日期", "日期", "时间", "時間", "datetime", "date"),
    "type": ("交易类型", "交易類型", "收支", "资金方向", "資金方向", "type"),
    "direction": (
        "收/支",
        "收／支",
        "收支类型",
        "收支類型",
        "交易方向",
        "资金方向",
        "資金方向",
        "收付款",
        "收支",
        "direction",
        "income/expense",
    ),
    "merchant": ("交易对方", "交易對方", "商户名称", "商戶名稱", "商户", "商戶", "描述", "摘要", "merchant"),
    "amount": ("金额（元）", "金额(元)", "交易金额", "交易金額", "金额", "金額", "amount", "hkd"),
    "income_amount": ("收入", "收入金额", "收入金額", "收入（元）", "收入(元)", "income", "credit"),
    "expense_amount": ("支出", "支出金额", "支出金額", "支出（元）", "支出(元)", "expense", "debit"),
}
INCOME_WORDS = ("收入", "退款", "已全额退款", "已全額退款", "income", "refund", "credit")
NEUTRAL_WORDS = ("不计收支", "不計收支", "中性交易", "neutral", "not counted", "excluded")
EXPENSE_WORDS = ("支出", "消费", "消費", "付款", "扣款", "转出", "轉出", "expense", "debit")
AMOUNT_EXCLUDE_WORDS = (
    "优惠",
    "優惠",
    "折扣",
    "余额",
    "餘額",
    "退款",
    "手续费",
    "手續費",
    "积分",
    "積分",
    "balance",
    "discount",
    "refund",
    "fee",
)


def _normalized_header(value: str) -> str:
    return re.sub(r"\s+", "", value or "").strip().lower()


def _find_column(
    headers: list[str],
    aliases: tuple[str, ...],
    excluded_terms: tuple[str, ...] = (),
) -> int | None:
    normalized_aliases = {_normalized_header(alias) for alias in aliases}
    normalized_excluded = {_normalized_header(term) for term in excluded_terms}
    best: tuple[int, int] | None = None
    for index, header in enumerate(headers):
        normalized = _normalized_header(header)
        if any(term and term in normalized for term in normalized_excluded):
            continue
        if normalized in normalized_aliases:
            score = 100
        elif any(normalized.endswith(alias) for alias in normalized_aliases):
            score = 80
        elif any(normalized.startswith(alias) for alias in normalized_aliases):
            score = 70
        elif any(alias in normalized for alias in normalized_aliases):
            score = 50
        else:
            continue
        if best is None or score > best[0]:
            best = (score, index)
    return best[1] if best else None


def _bill_dialect(text: str) -> str:
    first_line = next((line for line in text.splitlines() if line.strip()), "")
    return "\t" if first_line.count("\t") > first_line.count(",") else ","


def _parse_bill_amount(value: str) -> float | None:
    cleaned = value.replace(",", "").replace("HK$", "").replace("HKD", "")
    cleaned = cleaned.replace("CNY", "").replace("RMB", "").replace("¥", "").replace("￥", "").strip()
    cleaned = re.sub(r"[^\d.\-]", "", cleaned)
    try:
        amount = float(cleaned)
    except ValueError:
        return None
    if not amount or abs(amount) > 1_000_000:
        return None
    return round(abs(amount), 2)


def _is_expense_row(direction: str, transaction_type: str, amount_text: str) -> bool:
    direction_text = _normalized_header(direction)
    type_text = _normalized_header(transaction_type)
    combined = f"{direction_text} {type_text}"
    if any(word in combined for word in NEUTRAL_WORDS):
        return False
    if any(word in combined for word in INCOME_WORDS):
        return False
    if any(word in combined for word in EXPENSE_WORDS):
        return True
    if amount_text.strip().startswith("-"):
        return True
    # Legacy exports without a direction column are treated as expenses.
    return not direction_text


def parse_bill_transactions(
    text: str,
    now: datetime,
    filename: str,
) -> list[ParsedTransaction]:
    delimiter = _bill_dialect(text)
    rows = list(csv.reader(StringIO(text), delimiter=delimiter))
    if not rows:
        return []
    header_index = None
    indexes: dict[str, int | None] = {}
    for index, row in enumerate(rows):
        candidate = {
            "date": _find_column(row, HEADER_ALIASES["date"]),
            "type": _find_column(row, HEADER_ALIASES["type"]),
            "direction": _find_column(row, HEADER_ALIASES["direction"]),
            "merchant": _find_column(row, HEADER_ALIASES["merchant"]),
            "amount": _find_column(
                row,
                HEADER_ALIASES["amount"],
                AMOUNT_EXCLUDE_WORDS,
            ),
            "income_amount": _find_column(
                row,
                HEADER_ALIASES["income_amount"],
                AMOUNT_EXCLUDE_WORDS,
            ),
            "expense_amount": _find_column(
                row,
                HEADER_ALIASES["expense_amount"],
                AMOUNT_EXCLUDE_WORDS,
            ),
        }
        has_amount = candidate["amount"] is not None or candidate["expense_amount"] is not None
        if candidate["date"] is not None and has_amount:
            header_index = index
            indexes = candidate
            break
    if header_index is None:
        return []

    source_app = _source_app(f"{filename}\n{text}")
    parsed: list[ParsedTransaction] = []
    for row in rows[header_index + 1:]:
        if not any(cell.strip() for cell in row):
            continue
        def value(key: str) -> str:
            index = indexes.get(key)
            return row[index].strip() if index is not None and index < len(row) else ""

        if indexes.get("expense_amount") is not None:
            amount_text = value("expense_amount")
            amount = _parse_bill_amount(amount_text)
            if amount is None:
                continue
        else:
            amount_text = value("amount")
            amount = _parse_bill_amount(amount_text)
            if amount is None:
                continue
            direction_text = value("direction")
            if not _is_expense_row(direction_text, value("type"), amount_text):
                continue
        occurred_at = _find_datetime(value("date"), now)
        merchant = value("merchant") or "未命名消费"
        raw_row = delimiter.join(row)
        currency = _currency(raw_row)
        if source_app == "alipay" and not re.search(r"HK\$|HKD|港币|港幣", raw_row, re.IGNORECASE):
            currency = "CNY"
        parsed.append(
            ParsedTransaction(
                amount=amount,
                occurred_at=occurred_at or now,
                merchant=merchant[:80],
                category_hint=_classify(f"{merchant}\n{raw_row}"),
                source="bill",
                source_app=source_app,
                currency=currency,
                confidence=0.9 if occurred_at else 0.65,
                raw_text=raw_row,
                channel_hint=_channel(raw_row),
            )
        )
    return parsed
