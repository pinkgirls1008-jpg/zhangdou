from datetime import datetime, timedelta, timezone
import unittest

from server.transaction_parser import parse_bill_transactions, parse_transactions


NOW = datetime(2026, 11, 19, 12, 0, tzinfo=timezone(timedelta(hours=8)))


class TransactionParserTest(unittest.TestCase):
    def test_parses_hkd_payment_with_hong_kong_date(self):
        rows = parse_transactions(
            "付款成功\nHK$36.80\n2026年11月18日 21:18\n谭仔米线",
            NOW,
            "screenshot",
        )

        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].amount, 36.80)
        self.assertEqual(rows[0].merchant, "谭仔米线")
        self.assertEqual(rows[0].source_app, "wechat")
        self.assertEqual(rows[0].category_hint, "food")
        self.assertEqual(rows[0].occurred_at.isoformat(), "2026-11-18T21:18:00+08:00")

    def test_does_not_treat_bank_balance_as_expense(self):
        rows = parse_transactions(
            "余额 HK$2,000.00\n消费 HK$48.00\n2026-11-19 12:30",
            NOW,
            "screenshot",
        )

        self.assertEqual([row.amount for row in rows], [48.00])

    def test_parses_alipay_and_octopus_source_labels(self):
        alipay = parse_transactions(
            "支付宝\n支付成功\n¥25.50\n2026/11/17 08:05\n早餐店",
            NOW,
            "screenshot",
        )
        octopus = parse_transactions(
            "八達通 Octopus\n交易金額 HK$9.60\n2026-11-16 18:22\n地鐵",
            NOW,
            "screenshot",
        )

        self.assertEqual(alipay[0].source_app, "alipay")
        self.assertEqual(octopus[0].source_app, "octopus")
        self.assertEqual(octopus[0].category_hint, "commute")

    def test_parses_compact_chinese_timestamp_without_space(self):
        rows = parse_transactions(
            "付款成功\nHK$36.80\n2026年11月18日21:18\n谭仔米线",
            NOW,
            "screenshot",
        )

        self.assertEqual(rows[0].occurred_at.hour, 21)
        self.assertEqual(rows[0].occurred_at.minute, 18)

    def test_uses_now_when_date_is_missing_but_marks_lower_confidence(self):
        rows = parse_transactions(
            "付款成功\nHK$12.00\n便利店",
            NOW,
            "screenshot",
        )

        self.assertEqual(rows[0].occurred_at, NOW)
        self.assertLess(rows[0].confidence, 0.8)

    def test_rejects_zero_and_balance_only_text(self):
        self.assertEqual(parse_transactions("余额 HK$500.00", NOW, "screenshot"), [])
        self.assertEqual(parse_transactions("消费 HK$0.00", NOW, "screenshot"), [])

    def test_classifies_online_channel_from_merchant_terms(self):
        rows = parse_transactions(
            "淘宝订单\n付款成功\nCNY 128.00\n2026-11-15 20:15\n服饰旗舰店",
            NOW,
            "screenshot",
        )

        self.assertEqual(rows[0].channel_hint, "online")
        self.assertEqual(rows[0].category_hint, "clothing")

    def test_parses_english_payment_screenshot_merchant_and_food_category(self):
        rows = parse_transactions(
            "PAYMENT SUCCESS\nHK$36.80\n2026-11-18 21:18\nTamJai Mixian\nWeChat Pay",
            NOW,
            "screenshot",
        )

        self.assertEqual(rows[0].merchant, "TamJai Mixian")
        self.assertEqual(rows[0].category_hint, "food")
        self.assertEqual(rows[0].source_app, "wechat")

    def test_english_store_receipt_prefers_total_over_reference_number(self):
        text = (
            "LOG-ON\n"
            "Festival Wa1k\n"
            "UG,Shop 01,Kowloon Tong\n"
            "Shop\n"
            "4/4\n"
            "Ref7241410.11.2026\n"
            "Operator:\n"
            "25273\n"
            "14:15:59\n"
            "301628321 ST\n"
            "268.0\n"
            "268.0\n"
            "*\n"
            "1CHARMERAMi1lennium\n"
            "Total\n"
            "268.0\n"
            "Total Qty\n"
            "Alipay\n"
            "HKD\n"
            "268.0\n"
            "Txnc :2026110999401001750270007992\n"
            "OTNo:0004004007241420261110141604\n"
        )

        rows = parse_transactions(text, NOW, "receipt")

        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].amount, 268.0)
        self.assertEqual(rows[0].merchant, "LOG-ON")
        self.assertEqual(rows[0].currency, "HKD")
        self.assertEqual(rows[0].source_app, "alipay")
        self.assertEqual(rows[0].occurred_at.date().isoformat(), "2026-11-10")

    def test_english_receipt_prefers_amount_due_over_item_and_tax_totals(self):
        text = (
            "CITY CAFE\n"
            "Americano 32.00\n"
            "Croissant 28.00\n"
            "Subtotal 60.00\n"
            "Tax 1.50\n"
            "TOTAL HKD 61.50\n"
            "2026-11-19 09:30\n"
            "Visa\n"
        )

        rows = parse_transactions(text, NOW, "receipt")

        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].amount, 61.5)
        self.assertEqual(rows[0].merchant, "CITY CAFE")

    def test_date_without_currency_amount_is_not_treated_as_paid_amount(self):
        text = (
            "LOG-ON\n"
            "10.11.2026\n"
            "Visa\n"
        )

        rows = parse_transactions(text, NOW, "receipt")

        self.assertEqual(rows, [])

    def test_preserves_original_currency(self):
        alipay = parse_transactions(
            "支付宝\n付款成功\nCNY 25.50\n2026-11-17 08:05\n早餐店",
            NOW,
            "screenshot",
        )
        octopus = parse_transactions(
            "八达通\nHK$9.60\n2026-11-16 18:22\n港铁",
            NOW,
            "screenshot",
        )

        self.assertEqual(alipay[0].currency, "CNY")
        self.assertEqual(octopus[0].currency, "HKD")

    def test_parses_multiple_inline_ocr_rows(self):
        rows = parse_transactions(
            "2026-11-18 12:30 谭仔米线 HK$36.80\n"
            "2026-11-18 18:22 港铁 HK$9.60",
            NOW,
            "bill",
        )

        self.assertEqual(len(rows), 2)
        self.assertEqual([row.amount for row in rows], [36.8, 9.6])
        self.assertEqual([row.merchant for row in rows], ["谭仔米线", "港铁"])

    def test_parses_long_screenshot_with_separate_line_fields(self):
        text = (
            "微信支付账单\n"
            "谭仔米线\n"
            "-HK$36.80\n"
            "2026年11月18日 21:18\n"
            "港铁\n"
            "-HK$9.60\n"
            "2026年11月18日 13:02\n"
            "惠康超市\n"
            "-HK$128.40\n"
            "2026年11月17日 19:20\n"
        )

        rows = parse_transactions(text, NOW, "screenshot")

        self.assertEqual(len(rows), 3)
        self.assertEqual([row.amount for row in rows], [36.8, 9.6, 128.4])
        self.assertEqual([row.merchant for row in rows], ["谭仔米线", "港铁", "惠康超市"])
        self.assertEqual(rows[1].category_hint, "commute")

    def test_parses_long_screenshot_with_date_before_each_order(self):
        text = (
            "支付宝交易记录\n"
            "2026-11-18 21:18\n"
            "谭仔米线\n"
            "¥36.80\n"
            "2026-11-18 13:02\n"
            "港铁\n"
            "¥9.60\n"
        )

        rows = parse_transactions(text, NOW, "screenshot")

        self.assertEqual(len(rows), 2)
        self.assertEqual([row.amount for row in rows], [36.8, 9.6])
        self.assertEqual([row.currency for row in rows], ["CNY", "CNY"])

    def test_parses_long_screenshot_with_month_day_and_relative_times(self):
        text = (
            "11月18日 21:18\n"
            "谭仔米线\n"
            "HK$36.80\n"
            "昨天 13:02\n"
            "港铁\n"
            "HK$9.60\n"
        )

        rows = parse_transactions(text, NOW, "screenshot")

        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0].occurred_at.year, 2026)
        self.assertEqual(rows[1].occurred_at.date().isoformat(), "2026-11-18")

    def test_csv_selects_real_amount_not_discount_or_balance_columns(self):
        text = (
            "交易时间,交易类型,交易对方,优惠金额(元),余额(元),金额(元)\n"
            "2026-11-18 12:30,商户消费,谭仔米线,0.00,2000.00,36.80\n"
            "2026-11-18 18:22,商户消费,港铁,0.00,1990.40,9.60\n"
        )

        rows = parse_bill_transactions(text, NOW, "wechat.csv")

        self.assertEqual([row.amount for row in rows], [36.8, 9.6])

    def test_parses_multiple_bill_rows_and_skips_income(self):
        text = (
            "交易时间,交易类型,交易对方,金额\n"
            "2026-11-18 12:30,商户消费,谭仔米线,36.80\n"
            "2026-11-18 14:10,收入,朋友转账,100.00\n"
            "2026-11-18 18:22,商户消费,港铁,9.60\n"
        )

        rows = parse_bill_transactions(text, NOW, "wechat.csv")

        self.assertEqual([row.amount for row in rows], [36.80, 9.60])
        self.assertEqual([row.category_hint for row in rows], ["food", "commute"])

    def test_wechat_csv_uses_slash_direction_column_and_keeps_only_expenses(self):
        text = (
            "微信支付账单明细\n"
            "微信昵称：[REDACTED]\n"
            "导出时间：[2026-11-19 12:00:00]\n"
            "----------------------微信支付账单明细列表--------------------\n"
            "交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态\n"
            "2026-11-18 12:30,商户消费,谭仔米线,午餐,支出,¥36.80,零钱,支付成功\n"
            "2026-11-18 14:10,转账,朋友转账,生活费,收入,¥100.00,零钱,已存入零钱\n"
            "2026-11-18 15:20,零钱提现,零钱提现,提现,不计收支,¥200.00,零钱,提现成功\n"
            "2026-11-18 16:00,其他,系统调整,未知方向,其他,¥1.00,零钱,处理中\n"
            "2026-11-18 18:22,商户消费,港铁,交通,支出,¥9.60,零钱,支付成功\n"
        )

        rows = parse_bill_transactions(text, NOW, "wechat.csv")

        self.assertEqual([row.amount for row in rows], [36.8, 9.6])
        self.assertEqual([row.merchant for row in rows], ["谭仔米线", "港铁"])

    def test_wechat_csv_finds_header_after_long_export_preamble(self):
        preamble = "\n".join([
            "微信支付账单明细",
            "微信昵称：[REDACTED]",
            "起始时间：[2026-08-15 00:00:00] 终止时间：[2026-11-15 00:46:21]",
            "导出类型：[全部账单]",
            "导出时间：[2026-11-15 00:46:21]",
            "",
            "共347笔记录",
            "收入：26笔 24086.73元",
            "支出：321笔 23219.24元",
            "中性交易：0笔 0.00元",
            "注：",
            "1. 充值/提现/理财通购买/零钱通存取/信用卡还款等交易，将计入中性交易",
            "2. 本明细仅记录在微信支付中成功支付的交易",
            "3. 本明细仅供个人对账使用",
            "4. 本账单导出时间均为UTC+08:00时间",
            "",
            "----------------------微信支付账单明细列表--------------------",
        ])
        text = (
            f"{preamble}\n"
            "交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态\n"
            "2026-11-18 12:30,商户消费,谭仔米线,午餐,支出,¥36.80,零钱,支付成功\n"
            "2026-11-18 14:10,转账,朋友转账,生活费,收入,¥100.00,零钱,已存入零钱\n"
            "2026-11-18 18:22,商户消费,港铁,交通,支出,¥9.60,零钱,支付成功\n"
        )

        rows = parse_bill_transactions(text, NOW, "wechat.csv")

        self.assertEqual([row.amount for row in rows], [36.8, 9.6])

    def test_wechat_csv_supports_separate_income_and_expense_amount_columns(self):
        text = (
            "交易时间,交易类型,交易对方,收入(元),支出(元),当前状态\n"
            "2026-11-18 14:10,转账,朋友转账,100.00,0.00,已存入零钱\n"
            "2026-11-18 12:30,商户消费,谭仔米线,0.00,36.80,支付成功\n"
            "2026-11-18 18:22,商户消费,港铁,0.00,9.60,支付成功\n"
        )

        rows = parse_bill_transactions(text, NOW, "wechat.csv")

        self.assertEqual([row.amount for row in rows], [36.8, 9.6])
        self.assertEqual([row.merchant for row in rows], ["谭仔米线", "港铁"])

    def test_parses_alipay_bill_header_variants(self):
        text = (
            "交易时间\t交易分类\t交易对方\t收/支\t金额（元）\n"
            "2026/11/17 08:05\t餐饮美食\t早餐店\t支出\t25.50\n"
        )

        rows = parse_bill_transactions(text, NOW, "alipay.txt")

        self.assertEqual(rows[0].merchant, "早餐店")
        self.assertEqual(rows[0].source_app, "alipay")

    def test_chinese_receipt_total_line_amount_is_parsed(self):
        text = (
            "惠康超市\n"
            "合计 128.40\n"
            "2026-11-18 19:20\n"
            "八达通\n"
        )

        rows = parse_transactions(text, NOW, "receipt")

        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].amount, 128.40)
        self.assertEqual(rows[0].merchant, "惠康超市")

    def test_chinese_receipt_single_line_total_is_parsed(self):
        text = "总计 268.00\n2026-11-18 19:20"

        rows = parse_transactions(text, NOW, "receipt")

        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].amount, 268.0)

    def test_parses_hong_kong_day_month_dates_in_alipayhk_screenshots(self):
        text = (
            "COFFEE CONCEPTS (HK)\n"
            "-HKD 51.00\n"
            "18/11 18:05\n"
            "給Lauren的過數\n"
            "-HKD 64.00\n"
            "18/11 17:51\n"
            "Cafe de Coral Group Ltd\n"
            "-HKD 43.00\n"
            "17/11 18:29\n"
            "Cafe de Coral Group Ltd\n"
            "-HKD 26.00\n"
            "13/11 10:34\n"
            "泛亚饮食浸会大学邵逸夫大楼\n"
            "-HKD 61.60\n"
            "12/11 18:03\n"
            "Maxim's Caterers Ltd\n"
            "-HKD 42.00\n"
            "11/11 17:29\n"
            "泛亚饮食浸会大学邵逸夫大楼\n"
            "-HKD 32.00\n"
            "11/11 11:35\n"
        )

        rows = parse_transactions(text, NOW, "screenshot")

        self.assertEqual(len(rows), 7)
        self.assertEqual(
            [row.amount for row in rows],
            [51.0, 64.0, 43.0, 26.0, 61.6, 42.0, 32.0],
        )
        self.assertEqual(rows[0].merchant, "COFFEE CONCEPTS (HK)")
        self.assertEqual(rows[0].currency, "HKD")
        self.assertEqual(rows[0].occurred_at.isoformat(), "2026-11-18T18:05:00+08:00")
        self.assertEqual(rows[1].occurred_at.isoformat(), "2026-11-18T17:51:00+08:00")

    def test_parses_taobao_order_list_paid_amounts(self):
        text = (
            "全部订单\n"
            "待收货\n"
            "淘宝Vivier薇薇儿家居>\n"
            "11.12\n"
            "查看物流\n"
            "实付款¥18.8\n"
            "已签收,待确认收货\n"
            "实木质翻盖透明收纳盒玩具盲盒\n"
            "¥13.2\n"
            "中号实木/海棠玻璃[桐木炭烧]\n"
            "您的快件已投递，收件人:家门口有...>\n"
            "实付款¥13.211.14\n"
            "更多\n"
            "淘宝一个礼物>\n"
            "韩系彩色星星雪梨纸氛围感礼物\n"
            "¥11.5\n"
        )

        rows = parse_transactions(text, NOW, "screenshot")

        self.assertEqual(len(rows), 2)
        self.assertEqual([row.amount for row in rows], [18.8, 13.2])
        self.assertEqual([row.merchant for row in rows], ["Vivier薇薇儿家居", "Vivier薇薇儿家居"])
        self.assertEqual([row.currency for row in rows], ["CNY", "CNY"])
        self.assertEqual([row.channel_hint for row in rows], ["online", "online"])
        self.assertEqual(rows[0].occurred_at.date().isoformat(), "2026-11-12")
        self.assertEqual(rows[1].occurred_at.date().isoformat(), "2026-11-14")
        self.assertEqual(rows[1].source_app, "taobao")

    def test_bill_amount_rejects_implausible_magnitudes(self):
        text = (
            "交易时间,交易类型,交易对方,金额\n"
            "2026-11-18 12:30,商户消费,某商户,20240115\n"
            "2026-11-18 12:31,商户消费,谭仔米线,36.80\n"
        )

        rows = parse_bill_transactions(text, NOW, "wechat.csv")

        self.assertEqual([row.amount for row in rows], [36.8])


if __name__ == "__main__":
    unittest.main()
