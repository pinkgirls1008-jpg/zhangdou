import { localMonthKey, monthKeyFromIso } from "./model.js";

function sum(items, getter = item => item.amount) {
  return items.reduce((total, item) => total + Number(getter(item) || 0), 0);
}

export function calculateImpulse(transactions, state = null, month = null) {
  const selectedMonth = month || localMonthKey(new Date());
  const monthly = transactions
    .filter(item => monthKeyFromIso(item.occurredAt) === selectedMonth)
    .sort((left, right) => new Date(left.occurredAt) - new Date(right.occurredAt));
  const flagged = monthly.filter(item => item.isImpulse);
  const total = sum(monthly);
  const impulseAmount = sum(flagged);
  const share = total > 0 ? impulseAmount / total : 0;
  const frequency = monthly.length ? flagged.length / monthly.length : 0;
  const score = Math.round(Math.min(100, (share * 0.5 + frequency * 0.5) * 100));
  let label = "calm";
  if (score >= 70) label = "high";
  else if (score >= 45) label = "watch";
  else if (score >= 25) label = "steady";
  const reasonCounts = new Map();
  flagged.forEach(item => {
    (item.impulseReasons || []).forEach(reason => reasonCounts.set(reason, (reasonCounts.get(reason) || 0) + 1));
  });
  const reasons = [...reasonCounts.entries()]
    .sort((left, right) => right[1] - left[1])
    .map(([reason]) => reason);
  return {
    score,
    label,
    count: flagged.length,
    frequency,
    amount: Math.round(impulseAmount * 100) / 100,
    share,
    reasons,
    items: monthly.map(item => ({
      transaction: item,
      isImpulse: Boolean(item.isImpulse),
      reasons: item.impulseReasons || []
    }))
  };
}

function normalizePercentages(values) {
  const total = sum(Object.values(values), value => value);
  if (total <= 0) return values;
  const entries = Object.entries(values);
  const percentages = {};
  let assigned = 0;
  entries.forEach(([key, value], index) => {
    if (index === entries.length - 1) {
      percentages[key] = Math.max(0, 100 - assigned);
    } else {
      percentages[key] = Math.round((value / total) * 100);
      assigned += percentages[key];
    }
  });
  return percentages;
}

function referenceMonths(month, count = 3) {
  const [year, monthNumber] = month.split("-").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(year, monthNumber - 1 - index, 1);
    return localMonthKey(date);
  });
}

export function buildBudgetSuggestion(state, month) {
  const categories = state.categories.filter(item => !item.archived);
  const historyMonths = referenceMonths(month);
  const history = state.transactions.filter(item => historyMonths.includes(monthKeyFromIso(item.occurredAt)));
  const historyTotals = {};
  categories.forEach(category => {
    historyTotals[category.id] = sum(history.filter(item => item.categoryId === category.id));
  });
  const historyTotal = sum(Object.values(historyTotals), value => value);
  const defaultTotal = sum(categories, item => item.budgetPercentage || 0) || categories.length;
  const weights = {};
  categories.forEach(category => {
    const fallback = category.budgetPercentage || (defaultTotal ? (100 / categories.length) : 0);
    const historical = historyTotal > 0 ? (historyTotals[category.id] / historyTotal) * 100 : fallback;
    weights[category.id] = fallback * 0.7 + historical * 0.3;
  });

  const selectedMonth = Number(month.split("-")[1]);
  const impulse = calculateImpulse(state.transactions, state, month);
  const seasonal = {
    11: { clothing: 5, daily: 4, food: -3, housing: -2, commute: -4 },
    12: { clothing: 5, daily: 3, food: 1, housing: -3, commute: -6 },
    1: { clothing: 3, daily: 4, food: -1, housing: -2, commute: -4 },
    2: { clothing: 1, daily: 6, food: -2, housing: -1, commute: -4 },
    3: { clothing: 2, daily: 6, food: -2, housing: -2, commute: -4 }
  }[selectedMonth] || {};
  Object.entries(seasonal).forEach(([categoryId, adjustment]) => {
    if (weights[categoryId] !== undefined) {
      weights[categoryId] = Math.max(1, weights[categoryId] + adjustment);
    }
  });
  const percentages = normalizePercentages(weights);
  const configured = Number(state.budgets?.[month]?.totalBudget || 0);
  const totalBudget = configured > 0
    ? configured
    : historyTotal > 0
      ? Math.round(historyTotal * 0.95)
      : 5000;
  const explanations = [];
  const adviceCodes = [];
  if ([11, 12, 1, 2, 3].includes(selectedMonth)) {
    explanations.push(`${selectedMonth} 月香港正值换季，建议为衣物和日用品留出更灵活的预算。`);
    adviceCodes.push({
      key: "seasonalMonth",
      values: { month: selectedMonth }
    });
  }
  if (selectedMonth === 11) {
    explanations.push("11 月转凉，买衣服与日用品比例已适度提高。");
    adviceCodes.push({ key: "seasonalNov", values: {} });
  }
  if (historyTotal === 0) {
    explanations.push("历史记录还不多，当前采用默认比例；记账后会逐渐按你的真实习惯校准。");
    adviceCodes.push({ key: "noHistory", values: {} });
  }
  if (impulse.score >= 55 || impulse.amount > 0) {
    adviceCodes.push({
      key: "impulseBudgetAdvice",
      values: {
        score: impulse.score,
        amount: impulse.amount.toFixed(2)
      }
    });
  }
  return {
    month,
    totalBudget,
    amounts: Object.fromEntries(
      Object.entries(percentages).map(([id, percentage]) => [
        id,
        Math.round(totalBudget * percentage) / 100
      ])
    ),
    percentages,
    explanations,
    adviceCodes,
    impulseScore: impulse.score,
    impulseAmount: impulse.amount,
    impulseFrequency: impulse.frequency
  };
}

function inPeriod(item, period, anchor) {
  const date = new Date(item.occurredAt);
  if (period === "day") {
    return date.getFullYear() === anchor.getFullYear() &&
      date.getMonth() === anchor.getMonth() &&
      date.getDate() === anchor.getDate();
  }
  if (period === "week") {
    const start = new Date(anchor);
    start.setHours(0, 0, 0, 0);
    const day = start.getDay() || 7;
    start.setDate(start.getDate() - day + 1);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    return date >= start && date < end;
  }
  if (period === "month") {
    return date.getFullYear() === anchor.getFullYear() && date.getMonth() === anchor.getMonth();
  }
  return date.getFullYear() === anchor.getFullYear();
}

function lineBuckets(items, period, anchor) {
  const values = [];
  if (period === "year") {
    for (let month = 0; month < 12; month += 1) {
      const amount = sum(items.filter(item => new Date(item.occurredAt).getMonth() === month));
      values.push({ label: `${month + 1}`, amount });
    }
    return values;
  }
  if (period === "month") {
    const lastDay = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
    for (let day = 1; day <= lastDay; day += 1) {
      values.push({
        label: String(day),
        amount: sum(items.filter(item => new Date(item.occurredAt).getDate() === day))
      });
    }
    return values;
  }
  if (period === "week") {
    const start = new Date(anchor);
    start.setHours(0, 0, 0, 0);
    const day = start.getDay() || 7;
    start.setDate(start.getDate() - day + 1);
    for (let index = 0; index < 7; index += 1) {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      values.push({
        label: `${date.getMonth() + 1}/${date.getDate()}`,
        amount: sum(items.filter(item => {
          const current = new Date(item.occurredAt);
          return current.getFullYear() === date.getFullYear() &&
            current.getMonth() === date.getMonth() &&
            current.getDate() === date.getDate();
        }))
      });
    }
    return values;
  }
  for (let hour = 0; hour < 24; hour += 1) {
    values.push({
      label: String(hour).padStart(2, "0"),
      amount: sum(items.filter(item => new Date(item.occurredAt).getHours() === hour))
    });
  }
  return values;
}

export function buildChartData(transactions, period = "month", anchor = new Date()) {
  const items = transactions.filter(item => inPeriod(item, period, anchor));
  const totals = new Map();
  items.forEach(item => {
    totals.set(item.categoryId, (totals.get(item.categoryId) || 0) + Number(item.amount));
  });
  const total = sum(items);
  const pie = [...totals.entries()]
    .map(([categoryId, amount]) => {
      const first = items.find(item => item.categoryId === categoryId);
      return {
        categoryId,
        name: first?.categoryNameSnapshot || categoryId,
        amount: Math.round(amount * 100) / 100,
        percentage: total > 0 ? Math.round((amount / total) * 1000) / 10 : 0
      };
    })
    .sort((left, right) => right.amount - left.amount);
  return {
    period,
    total: Math.round(total * 100) / 100,
    count: items.length,
    pie,
    line: lineBuckets(items, period, anchor)
  };
}

export function chartMonthSummary(state, month) {
  const items = state.transactions.filter(item => monthKeyFromIso(item.occurredAt) === month);
  return {
    total: sum(items),
    count: items.length,
    categories: Object.fromEntries(
      state.categories.map(category => [
        category.id,
        sum(items.filter(item => item.categoryId === category.id))
      ])
    )
  };
}
