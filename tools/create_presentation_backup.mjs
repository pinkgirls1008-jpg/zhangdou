import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

import {
  addTransaction,
  createDefaultState,
  updateBudget
} from "../js/model.js";
import { createBackup } from "../js/storage.js";

const anchor = new Date("2026-11-19T12:00:00+08:00");
let state = createDefaultState(anchor);
state.language = "zh";
state.onboardingComplete = true;
state.baseCurrency = "HKD";
state.selectedMonth = "2026-11";
state.exchangeRates = { "CNY-HKD": 1.08 };
state = updateBudget(state, "2026-11", 10000, {
  food: { percentage: 24 },
  clothing: { percentage: 14 },
  housing: { percentage: 35 },
  commute: { percentage: 8 },
  daily: { percentage: 19 }
});

const rows = [
  ["2026-09-03T09:10:00+08:00", 3400, "housing", "offline", "九月宿舍费", "manual"],
  ["2026-09-07T12:20:00+08:00", 42, "food", "offline", "食堂午餐", "manual"],
  ["2026-09-16T18:30:00+08:00", 89, "daily", "offline", "惠康日用品", "manual"],
  ["2026-10-04T10:00:00+08:00", 3400, "housing", "offline", "十月宿舍费", "manual"],
  ["2026-10-09T20:15:00+08:00", 268, "clothing", "online", "秋季外套", "manual"],
  ["2026-10-18T12:40:00+08:00", 58, "food", "offline", "周末午餐", "manual"],
  ["2026-11-02T08:12:00+08:00", 9.6, "commute", "offline", "港铁", "manual"],
  ["2026-11-04T19:35:00+08:00", 46.8, "food", "offline", "谭仔米线", "screenshot"],
  ["2026-11-06T11:20:00+08:00", 128.4, "daily", "offline", "超市采购", "manual"],
  ["2026-11-09T09:10:00+08:00", 3400, "housing", "offline", "十一月宿舍费", "manual"],
  ["2026-11-11T22:48:00+08:00", 520, "clothing", "online", "双十一没忍住，奖励自己", "manual"],
  ["2026-11-13T13:05:00+08:00", 38, "food", "offline", "午餐", "manual"],
  ["2026-11-15T18:36:00+08:00", 15.6, "commute", "offline", "巴士", "manual"],
  ["2026-11-17T21:08:00+08:00", 52.3, "daily", "offline", "屈臣氏", "manual"],
  ["2026-11-18T12:30:00+08:00", 36.8, "food", "offline", "谭仔米线", "screenshot"]
];

for (const [occurredAt, amount, categoryId, channelId, note, source] of rows) {
  state = addTransaction(state, {
    occurredAt,
    amount,
    originalAmount: amount,
    originalCurrency: "HKD",
    exchangeRate: 1,
    categoryId,
    channelId,
    note,
    source
  });
}

state.transactions.push({
  id: "demo-cny-order",
  amount: 108,
  currency: "HKD",
  originalAmount: 100,
  originalCurrency: "CNY",
  exchangeRate: 1.08,
  occurredAt: "2026-11-16T20:10:00.000Z",
  categoryId: "daily",
  categoryNameSnapshot: "日用品",
  channelId: "online",
  channelNameSnapshot: "网购",
  note: "淘宝收纳用品",
  source: "screenshot",
  sourceApp: "alipay",
  isImpulse: false,
  impulseReasons: [],
  createdAt: anchor.toISOString(),
  updatedAt: anchor.toISOString(),
  importKey: "demo-cny-order"
});

state.selectedMonth = "2026-11";
const outputDir = resolve("presentation");
mkdirSync(outputDir, { recursive: true });
writeFileSync(
  resolve(outputDir, "zhangdou-demo-backup.json"),
  JSON.stringify(createBackup(state), null, 2),
  "utf8"
);

