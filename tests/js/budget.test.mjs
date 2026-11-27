import test from "node:test";
import assert from "node:assert/strict";

import {
  createDefaultState,
  evaluateBudgetAlerts,
  markBudgetAlerts,
  updateBudget
} from "../../js/model.js";

const NOW = new Date("2026-11-19T04:00:00.000Z");

function tx(amount, categoryId, id) {
  return {
    id,
    amount,
    currency: "HKD",
    occurredAt: "2026-11-19T12:30:00+08:00",
    categoryId,
    categoryNameSnapshot: categoryId,
    channelId: "offline",
    channelNameSnapshot: "线下",
    note: "",
    source: "manual",
    sourceApp: "",
    isImpulse: false,
    impulseReasons: [],
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    importKey: ""
  };
}

test("updates total budget and category rule amounts", () => {
  const state = createDefaultState(NOW);
  const updated = updateBudget(state, "2026-11", 5000, {
    food: { percentage: 30 },
    clothing: { percentage: 20 },
    housing: { percentage: 25 },
    commute: { percentage: 10 },
    daily: { percentage: 15 }
  });

  assert.equal(updated.budgets["2026-11"].totalBudget, 5000);
  assert.equal(updated.budgets["2026-11"].rules.food.percentage, 30);
  assert.equal(updated.budgets["2026-11"].rules.food.amount, 1500);
});

test("returns total and category alerts once spending reaches half", () => {
  const state = updateBudget(createDefaultState(NOW), "2026-11", 1000, {
    food: { percentage: 50 },
    clothing: { percentage: 10 },
    housing: { percentage: 20 },
    commute: { percentage: 10 },
    daily: { percentage: 10 }
  });
  state.transactions = [tx(250, "food", "1"), tx(250, "daily", "2")];

  const alerts = evaluateBudgetAlerts(state, "2026-11");

  assert.deepEqual(
    alerts.map(alert => alert.type),
    ["total", "category", "category"]
  );
  assert.equal(alerts[0].ratio, 0.5);
  assert.deepEqual(
    alerts.filter(alert => alert.type === "category").map(alert => alert.categoryId).sort(),
    ["daily", "food"]
  );

  const marked = markBudgetAlerts(state, "2026-11", alerts);
  assert.deepEqual(evaluateBudgetAlerts(marked, "2026-11"), []);
});

test("saving budget replaces archived category rules and archived categories do not alert", () => {
  let state = createDefaultState(NOW);
  state = {
    ...state,
    categories: [
      ...state.categories,
      {
        id: "pet",
        nameZh: "宠物",
        nameEn: "Pet",
        icon: "类",
        color: "#000",
        isSystem: false,
        archived: true,
        budgetPercentage: 0
      }
    ]
  };
  state = updateBudget(state, "2026-11", 1000, {
    pet: { percentage: 20 },
    food: { percentage: 60 },
    clothing: { percentage: 10 },
    housing: { percentage: 10 },
    commute: { percentage: 0 },
    daily: { percentage: 0 }
  });
  state = updateBudget(state, "2026-11", 1000, {
    food: { percentage: 50 },
    clothing: { percentage: 20 },
    housing: { percentage: 20 },
    commute: { percentage: 0 },
    daily: { percentage: 10 }
  });
  state.transactions = [tx(200, "pet", "pet-1")];

  const alerts = evaluateBudgetAlerts(state, "2026-11");

  assert.equal(state.budgets["2026-11"].rules.pet, undefined);
  assert.deepEqual(alerts, []);
});
