import test from "node:test";
import assert from "node:assert/strict";

import {
  addCustomCategory,
  addTransaction,
  archiveCategory,
  budgetStatus,
  convertToBase,
  createDefaultState,
  migrateLegacyState,
  normalizeState,
  updateTransaction,
} from "../../js/model.js";

const NOW = new Date("2026-11-19T04:00:00.000Z");

test("creates the five required categories and two spending channels", () => {
  const state = createDefaultState(NOW);

  assert.deepEqual(
    state.categories.filter(item => item.isSystem).map(item => item.id),
    ["food", "clothing", "housing", "commute", "daily"]
  );
  assert.deepEqual(
    state.channels.filter(item => item.isSystem).map(item => item.id),
    ["online", "offline"]
  );
  assert.equal(state.language, null);
  assert.equal(state.baseCurrency, "HKD");
});

test("migrates legacy category keys and preserves every amount", () => {
  const legacyTransactions = JSON.stringify([
    {
      id: "1",
      amount: 36.8,
      category: "food",
      occurredAt: "2026-11-18T13:18:00.000Z",
      note: "米线",
      source: "manual"
    }
  ]);

  const state = migrateLegacyState(legacyTransactions, "{}", NOW);

  assert.equal(state.transactions.length, 1);
  assert.equal(state.transactions[0].categoryId, "food");
  assert.equal(state.transactions[0].amount, 36.8);
  assert.equal(state.transactions[0].channelId, "offline");
  assert.equal(state.transactions[0].note, "米线");
});

test("reloading current state preserves category and channel ids", () => {
  const state = createDefaultState(NOW);
  const added = addTransaction(state, {
    amount: 420,
    occurredAt: "2026-11-19T12:30:00+08:00",
    categoryId: "clothing",
    channelId: "online",
    note: "外套"
  });

  const reloaded = normalizeState(structuredClone(added), NOW);

  assert.equal(reloaded.transactions[0].categoryId, "clothing");
  assert.equal(reloaded.transactions[0].categoryNameSnapshot, "买衣服");
  assert.equal(reloaded.transactions[0].channelId, "online");
});

test("converts a foreign currency only when a manual exchange rate exists", () => {
  const state = createDefaultState(NOW);
  state.exchangeRates["CNY-HKD"] = 1.08;

  assert.deepEqual(convertToBase(100, "CNY", state), { amount: 108, rate: 1.08 });
  delete state.exchangeRates["CNY-HKD"];
  assert.throws(() => convertToBase(100, "CNY", state), /EXCHANGE_RATE_REQUIRED/);
});

test("stores original currency metadata alongside base amount", () => {
  const state = createDefaultState(NOW);
  const added = addTransaction(state, {
    amount: 108,
    originalAmount: 100,
    originalCurrency: "CNY",
    exchangeRate: 1.08,
    occurredAt: "2026-11-19T12:30:00+08:00",
    categoryId: "clothing",
    channelId: "online",
    note: "外套"
  });

  assert.equal(added.transactions[0].amount, 108);
  assert.equal(added.transactions[0].originalAmount, 100);
  assert.equal(added.transactions[0].originalCurrency, "CNY");
  assert.equal(added.transactions[0].exchangeRate, 1.08);
});

test("adds and updates a transaction in the selected month", () => {
  const state = createDefaultState(NOW);
  state.selectedMonth = "2026-11";

  const added = addTransaction(state, {
    amount: 48,
    occurredAt: "2026-11-19T12:30:00+08:00",
    categoryId: "food",
    channelId: "offline",
    note: "午餐"
  });
  const updated = updateTransaction(added, added.transactions[0].id, {
    amount: 52,
    note: "午餐加饮料"
  });

  assert.equal(updated.transactions[0].amount, 52);
  assert.equal(updated.transactions[0].categoryNameSnapshot, "饮食");
  assert.equal(updated.transactions[0].channelNameSnapshot, "线下");
});

test("adds a typed custom category and preserves it in transaction history", () => {
  const state = createDefaultState(NOW);
  const withCategory = addCustomCategory(state, "宠物", "Pet");
  const custom = withCategory.categories.find(item => item.nameZh === "宠物");

  assert.ok(custom);
  assert.equal(custom.isSystem, false);
  assert.equal(custom.nameEn, "Pet");

  const added = addTransaction(withCategory, {
    amount: 199,
    occurredAt: "2026-11-19T12:30:00+08:00",
    categoryId: custom.id,
    channelId: "offline",
    note: "猫粮"
  });
  const archived = archiveCategory(added, custom.id);

  assert.equal(archived.categories.find(item => item.id === custom.id).archived, true);
  assert.equal(archived.transactions[0].categoryNameSnapshot, "宠物");
});

test("cannot archive a system category", () => {
  const state = createDefaultState(NOW);
  assert.throws(() => archiveCategory(state, "food"), /system category/i);
});

test("budget colors use exact boundaries", () => {
  assert.equal(budgetStatus(24.9, 100).color, "purple");
  assert.equal(budgetStatus(25, 100).color, "yellow");
  assert.equal(budgetStatus(49.9, 100).color, "yellow");
  assert.equal(budgetStatus(50, 100).color, "green");
  assert.equal(budgetStatus(100, 100).color, "green");
  assert.equal(budgetStatus(100.1, 100).color, "black");
  assert.equal(budgetStatus(0, 0).color, "black");
});
