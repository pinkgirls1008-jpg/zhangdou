import test from "node:test";
import assert from "node:assert/strict";

import { createDefaultState } from "../../js/model.js";
import {
  buildBudgetSuggestion,
  buildChartData,
  calculateImpulse
} from "../../js/analytics.js";

const NOW = new Date("2026-11-19T04:00:00.000Z");

function transaction(overrides = {}) {
  return {
    id: overrides.id || crypto.randomUUID(),
    amount: 30,
    currency: "HKD",
    occurredAt: "2026-11-18T12:00:00+08:00",
    categoryId: "food",
    categoryNameSnapshot: "饮食",
    channelId: "offline",
    channelNameSnapshot: "线下",
    note: "午餐",
    source: "manual",
    sourceApp: "",
    isImpulse: false,
    impulseReasons: [],
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    importKey: "",
    ...overrides
  };
}

test("flags late-night impulse wording and reports amount and frequency", () => {
  const state = createDefaultState(NOW);
  state.transactions = [
    transaction({ id: "calm", amount: 35, occurredAt: "2026-11-10T12:00:00+08:00" }),
    transaction({
      id: "impulse",
      amount: 220,
      occurredAt: "2026-11-18T23:20:00+08:00",
      note: "没忍住，奖励自己",
      categoryId: "clothing",
      categoryNameSnapshot: "买衣服"
    })
  ];

  const summary = calculateImpulse(state.transactions, state, "2026-11");

  assert.ok(summary.score > 0 && summary.score <= 100);
  assert.equal(summary.count, 1);
  assert.equal(summary.amount, 220);
  assert.equal(summary.frequency, 0.5);
  assert.ok(summary.reasons.some(reason => reason.includes("夜间")));
});

test("seasonal budget suggestion covers all active categories and explains November", () => {
  const state = createDefaultState(NOW);
  state.transactions = [
    transaction({ amount: 1200, categoryId: "housing", categoryNameSnapshot: "住宿" }),
    transaction({ amount: 800, categoryId: "food", categoryNameSnapshot: "饮食" }),
    transaction({ amount: 420, categoryId: "daily", categoryNameSnapshot: "日用品" }),
    transaction({ amount: 300, categoryId: "clothing", categoryNameSnapshot: "买衣服" }),
    transaction({ amount: 180, categoryId: "commute", categoryNameSnapshot: "通勤" })
  ];
  state.budgets["2026-11"] = {
    totalBudget: 5000,
    rules: {},
    alerts: { totalHalf: false, categoryHalf: [], overBudget: false }
  };

  const suggestion = buildBudgetSuggestion(state, "2026-11");

  assert.equal(suggestion.totalBudget, 5000);
  assert.equal(
    Object.values(suggestion.percentages).reduce((sum, value) => sum + value, 0),
    100
  );
  assert.ok(suggestion.percentages.clothing >= 10);
  assert.ok(suggestion.explanations.some(text => text.includes("11 月")));
});

test("day chart data includes amounts and percentages per category", () => {
  const state = createDefaultState(NOW);
  state.transactions = [
    transaction({ amount: 80, categoryId: "food", occurredAt: "2026-11-18T08:00:00+08:00" }),
    transaction({ amount: 20, categoryId: "commute", occurredAt: "2026-11-18T09:00:00+08:00" }),
    transaction({ amount: 30, categoryId: "food", occurredAt: "2026-11-17T08:00:00+08:00" })
  ];

  const data = buildChartData(state.transactions, "day", new Date("2026-11-18T12:00:00+08:00"));

  assert.equal(data.total, 100);
  assert.equal(data.pie[0].amount, 80);
  assert.equal(data.pie[0].percentage, 80);
  assert.ok(data.line.length >= 1);
});

test("empty chart data stays mathematically safe", () => {
  const data = buildChartData([], "week", NOW);

  assert.equal(data.total, 0);
  assert.deepEqual(data.pie, []);
  assert.ok(data.line.every(item => item.amount === 0));
});

test("budget pressure is applied in chronological order, not retroactively", () => {
  const state = createDefaultState(NOW);
  state.budgets["2026-11"] = {
    totalBudget: 100,
    rules: {},
    alerts: { totalHalf: false, categoryHalf: [], overBudget: false }
  };
  state.transactions = [
    transaction({
      id: "breakfast",
      amount: 10,
      note: "早餐",
      occurredAt: "2026-11-18T08:00:00+08:00"
    }),
    transaction({
      id: "dinner",
      amount: 90,
      note: "晚餐",
      occurredAt: "2026-11-18T20:00:00+08:00"
    })
  ];

  const summary = calculateImpulse(state.transactions, state, "2026-11");
  const breakfast = summary.items.find(item => item.transaction.id === "breakfast");
  const dinner = summary.items.find(item => item.transaction.id === "dinner");

  assert.ok(!breakfast.reasons.includes("已处于预算压力区间"));
  assert.ok(dinner.reasons.includes("已处于预算压力区间"));
});

test("budget suggestion includes impulse score and impulse amount context", () => {
  const state = createDefaultState(NOW);
  state.transactions = [
    transaction({
      amount: 300,
      occurredAt: "2026-11-18T23:20:00+08:00",
      note: "没忍住，奖励自己",
      categoryId: "clothing",
      categoryNameSnapshot: "买衣服"
    })
  ];

  const suggestion = buildBudgetSuggestion(state, "2026-11");

  assert.equal(typeof suggestion.impulseScore, "number");
  assert.equal(suggestion.impulseAmount, 300);
  assert.ok(suggestion.adviceCodes.some(item => item.key === "impulseBudgetAdvice"));
});
