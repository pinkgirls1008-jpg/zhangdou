const LEGACY_CATEGORY_MAP = {
  food: "food",
  吃饭: "food",
  "Food": "food",
  clothing: "clothing",
  买衣服: "clothing",
  "Clothing": "clothing",
  housing: "housing",
  住宿: "housing",
  "Housing": "housing",
  commute: "commute",
  通勤: "commute",
  "Commute": "commute",
  daily: "daily",
  日用品: "daily",
  "Daily goods": "daily"
};

export const SYSTEM_CATEGORIES = [
  { id: "food", nameZh: "饮食", nameEn: "Food", icon: "食", color: "#f4a261" },
  { id: "clothing", nameZh: "买衣服", nameEn: "Clothing", icon: "衣", color: "#e76f91" },
  { id: "housing", nameZh: "住宿", nameEn: "Housing", icon: "住", color: "#4dabf7" },
  { id: "commute", nameZh: "通勤", nameEn: "Commute", icon: "行", color: "#71c989" },
  { id: "daily", nameZh: "日用品", nameEn: "Daily goods", icon: "日", color: "#b08ae8" }
];

export const SYSTEM_CHANNELS = [
  { id: "online", nameZh: "网购", nameEn: "Online", type: "online" },
  { id: "offline", nameZh: "线下", nameEn: "In person", type: "offline" }
];

export function makeId(prefix = "id") {
  const suffix = globalThis.crypto?.randomUUID?.() ||
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${suffix}`;
}

export function localMonthKey(date) {
  const value = date instanceof Date ? date : new Date(date);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}`;
}

export function monthKeyFromIso(iso) {
  return localMonthKey(new Date(iso));
}

export function shiftMonthKey(monthKey, delta) {
  const [year, month] = monthKey.split("-").map(Number);
  return localMonthKey(new Date(year, month - 1 + delta, 1));
}

function categoryRecord(item) {
  return {
    ...item,
    archived: false,
    isSystem: true,
    budgetPercentage: {
      food: 24,
      clothing: 12,
      housing: 34,
      commute: 10,
      daily: 20
    }[item.id]
  };
}

function channelRecord(item) {
  return { ...item, archived: false, isSystem: true };
}

export function createDefaultState(now = new Date()) {
  return {
    version: 1,
    language: null,
    baseCurrency: "HKD",
    selectedMonth: localMonthKey(now),
    onboardingComplete: false,
    monthlyBudget: 0,
    impulseTracking: "off",
    knowsRatios: false,
    learnedRatios: null,
    learningStartMonth: "",
    transactions: [],
    categories: SYSTEM_CATEGORIES.map(categoryRecord),
    channels: SYSTEM_CHANNELS.map(channelRecord),
    budgets: {},
    savings: { goal: "", target: 0, saved: 0, transferredMonth: "" },
    exchangeRates: {}
  };
}

function safeParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return fallback;
  }
}

function legacyTransaction(item, state, now) {
  const categoryId = item.categoryId || LEGACY_CATEGORY_MAP[item.category] || "daily";
  const category = state.categories.find(entry => entry.id === categoryId);
  const channelId = item.channelId === "online" ? "online" : "offline";
  const channel = state.channels.find(entry => entry.id === channelId);
  return {
    id: item.id || makeId("txn"),
    amount: Math.round(Number(item.amount || 0) * 100) / 100,
    currency: item.currency || state.baseCurrency,
    occurredAt: item.occurredAt || now.toISOString(),
    categoryId,
    categoryNameSnapshot: item.categoryNameSnapshot || category?.nameZh || "日用品",
    channelId,
    channelNameSnapshot: item.channelNameSnapshot || channel?.nameZh || "线下",
    note: String(item.note || ""),
    source: item.source || "manual",
    sourceApp: item.sourceApp || "",
    isImpulse: Boolean(item.isImpulse),
    impulseReasons: Array.isArray(item.impulseReasons) ? item.impulseReasons : [],
    createdAt: item.createdAt || now.toISOString(),
    updatedAt: item.updatedAt || now.toISOString(),
    importKey: item.importKey || "",
    originalAmount: item.originalAmount ?? Number(item.amount || 0),
    originalCurrency: item.originalCurrency || item.currency || state.baseCurrency,
    exchangeRate: item.exchangeRate ?? 1
  };
}

export function migrateLegacyState(rawTransactions, rawSettings, now = new Date()) {
  const state = createDefaultState(now);
  const transactions = safeParse(rawTransactions, []);
  const settings = safeParse(rawSettings, {});
  state.transactions = Array.isArray(transactions)
    ? transactions.map(item => legacyTransaction(item, state, now))
    : [];
  state.language = settings.language === "en" ? "en" : settings.language === "zh" ? "zh" : null;
  state.baseCurrency = settings.baseCurrency === "CNY" ? "CNY" : "HKD";
  state.selectedMonth = settings.selectedMonth || state.selectedMonth;
  return state;
}

export function normalizeState(raw, now = new Date()) {
  const defaults = createDefaultState(now);
  if (!raw || typeof raw !== "object") return defaults;
  const state = {
    ...defaults,
    ...raw,
    categories: Array.isArray(raw.categories) && raw.categories.length
      ? raw.categories
      : defaults.categories,
    channels: Array.isArray(raw.channels) && raw.channels.length
      ? raw.channels
      : defaults.channels,
    transactions: Array.isArray(raw.transactions) ? raw.transactions : [],
    budgets: raw.budgets && typeof raw.budgets === "object" ? raw.budgets : {},
    monthlyBudget: Math.max(0, Number(raw.monthlyBudget || 0)),
    impulseTracking: ["off", "learning", "on"].includes(raw.impulseTracking) ? raw.impulseTracking : "off",
    knowsRatios: Boolean(raw.knowsRatios),
    learnedRatios: raw.learnedRatios && typeof raw.learnedRatios === "object" ? raw.learnedRatios : null,
    learningStartMonth: String(raw.learningStartMonth || ""),
    savings: raw.savings && typeof raw.savings === "object"
      ? {
          goal: String(raw.savings.goal || "").slice(0, 40),
          target: Math.max(0, Number(raw.savings.target || 0)),
          saved: Math.max(0, Number(raw.savings.saved || 0)),
          transferredMonth: String(raw.savings.transferredMonth || "")
        }
      : defaults.savings,
    exchangeRates: raw.exchangeRates && typeof raw.exchangeRates === "object"
      ? raw.exchangeRates
      : {}
  };
  state.transactions = state.transactions.map(item => legacyTransaction(item, state, now));
  return state;
}

export function setSavingsGoal(state, draft) {
  const next = structuredClone(state);
  next.savings = {
    goal: String(draft.goal || "").slice(0, 40),
    target: Math.max(0, Number(draft.target || 0)),
    saved: Math.max(0, Number(draft.saved || 0)),
    transferredMonth: String(draft.transferredMonth ?? state.savings?.transferredMonth ?? "")
  };
  return next;
}

export function addTransaction(state, draft) {
  const amount = Math.round(Number(draft.amount) * 100) / 100;
  const occurredAt = new Date(draft.occurredAt);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Amount must be greater than zero.");
  if (Number.isNaN(occurredAt.getTime())) throw new Error("Occurred time is invalid.");
  const category = state.categories.find(item => item.id === draft.categoryId && !item.archived);
  if (!category) throw new Error("Category does not exist.");
  const channel = state.channels.find(item => item.id === draft.channelId && !item.archived);
  if (!channel) throw new Error("Channel does not exist.");
  const now = new Date().toISOString();
  const next = structuredClone(state);
  next.transactions.push({
    id: makeId("txn"),
    amount,
    currency: draft.currency || state.baseCurrency,
    occurredAt: occurredAt.toISOString(),
    categoryId: category.id,
    categoryNameSnapshot: category.nameZh,
    channelId: channel.id,
    channelNameSnapshot: channel.nameZh,
    note: String(draft.note || "").slice(0, 80),
    source: draft.source || "manual",
    sourceApp: draft.sourceApp || "",
    isImpulse: false,
    impulseReasons: [],
    createdAt: now,
    updatedAt: now,
    importKey: draft.importKey || "",
    originalAmount: Number(draft.originalAmount ?? amount),
    originalCurrency: draft.originalCurrency || draft.currency || state.baseCurrency,
    exchangeRate: Number(draft.exchangeRate ?? 1)
  });
  next.selectedMonth = localMonthKey(occurredAt);
  return next;
}

export function updateTransaction(state, id, changes) {
  const next = structuredClone(state);
  const index = next.transactions.findIndex(item => item.id === id);
  if (index < 0) throw new Error("Transaction does not exist.");
  const current = next.transactions[index];
  const amount = changes.amount === undefined ? current.amount : Number(changes.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Amount must be greater than zero.");
  const occurredAt = changes.occurredAt ? new Date(changes.occurredAt) : new Date(current.occurredAt);
  if (Number.isNaN(occurredAt.getTime())) throw new Error("Occurred time is invalid.");
  const category = changes.categoryId
    ? next.categories.find(item => item.id === changes.categoryId && !item.archived)
    : next.categories.find(item => item.id === current.categoryId);
  const channel = changes.channelId
    ? next.channels.find(item => item.id === changes.channelId && !item.archived)
    : next.channels.find(item => item.id === current.channelId);
  if (!category || !channel) throw new Error("Category or channel does not exist.");
  next.transactions[index] = {
    ...current,
    ...changes,
    amount: Math.round(amount * 100) / 100,
    occurredAt: occurredAt.toISOString(),
    categoryId: category.id,
    categoryNameSnapshot: category.nameZh,
    channelId: channel.id,
    channelNameSnapshot: channel.nameZh,
    updatedAt: new Date().toISOString()
  };
  return next;
}

export function deleteTransaction(state, id) {
  const next = structuredClone(state);
  next.transactions = next.transactions.filter(item => item.id !== id);
  return next;
}

export function markImpulse(state, id, isImpulse) {
  const next = structuredClone(state);
  const transaction = next.transactions.find(item => item.id === id);
  if (!transaction) throw new Error("Transaction does not exist.");
  transaction.isImpulse = Boolean(isImpulse);
  transaction.impulseReasons = transaction.isImpulse
    ? (transaction.impulseReasons?.length ? transaction.impulseReasons : ["手动确认"])
    : [];
  transaction.updatedAt = new Date().toISOString();
  return next;
}

export function addCustomCategory(state, nameZh, nameEn = "") {
  const cleanZh = String(nameZh || "").trim();
  const cleanEn = String(nameEn || "").trim();
  if (!cleanZh && !cleanEn) throw new Error("Category name is required.");
  const next = structuredClone(state);
  next.categories.push({
    id: makeId("category"),
    nameZh: cleanZh || cleanEn,
    nameEn: cleanEn || cleanZh,
    icon: "类",
    color: "#d6a44d",
    isSystem: false,
    archived: false,
    budgetPercentage: 0
  });
  return next;
}

export function renameCategory(state, id, nameZh, nameEn) {
  const next = structuredClone(state);
  const category = next.categories.find(item => item.id === id);
  if (!category) throw new Error("Category does not exist.");
  category.nameZh = String(nameZh || category.nameZh).trim();
  category.nameEn = String(nameEn || category.nameEn).trim();
  return next;
}

export function archiveCategory(state, id) {
  const next = structuredClone(state);
  const category = next.categories.find(item => item.id === id);
  if (!category) throw new Error("Category does not exist.");
  category.archived = true;
  return next;
}

export function addCustomChannel(state, nameZh, nameEn, type) {
  const next = structuredClone(state);
  next.channels.push({
    id: makeId("channel"),
    nameZh: String(nameZh || "").trim() || "自定义",
    nameEn: String(nameEn || nameZh || "").trim() || "Custom",
    type: type === "online" ? "online" : "offline",
    isSystem: false,
    archived: false
  });
  return next;
}

export function renameChannel(state, id, nameZh, nameEn, type) {
  const next = structuredClone(state);
  const channel = next.channels.find(item => item.id === id);
  if (!channel) throw new Error("Channel does not exist.");
  channel.nameZh = String(nameZh || channel.nameZh).trim();
  channel.nameEn = String(nameEn || channel.nameEn).trim();
  if (type === "online" || type === "offline") channel.type = type;
  return next;
}

export function budgetStatus(spent, budget) {
  const budgetValue = Number(budget);
  const spentValue = Number(spent);
  if (!Number.isFinite(budgetValue) || budgetValue <= 0) {
    return { ratio: spentValue > 0 ? 1 : 0, color: "black" };
  }
  const ratio = spentValue / budgetValue;
  if (ratio > 1) return { ratio, color: "black" };
  if (ratio >= 0.5) return { ratio, color: "green" };
  if (ratio >= 0.25) return { ratio, color: "yellow" };
  return { ratio, color: "purple" };
}

export function monthTransactions(state, monthKey) {
  return state.transactions
    .filter(item => monthKeyFromIso(item.occurredAt) === monthKey)
    .sort((left, right) => new Date(right.occurredAt) - new Date(left.occurredAt));
}

export function applyMonthRollover(state, now = new Date()) {
  const previousMonth = shiftMonthKey(localMonthKey(now), -1);
  const savings = state.savings || { goal: "", target: 0, saved: 0, transferredMonth: "" };
  if (savings.transferredMonth === previousMonth) {
    return { state, leftover: 0, changed: false };
  }
  const spent = monthTransactions(state, previousMonth)
    .reduce((total, item) => total + Number(item.amount), 0);
  const budget = Number(state.budgets?.[previousMonth]?.totalBudget || 0);
  const leftover = budget > 0 ? Math.max(0, Math.round((budget - spent) * 100) / 100) : 0;
  const next = structuredClone(state);
  next.savings = {
    goal: String(savings.goal || ""),
    target: Number(savings.target || 0),
    saved: Math.max(0, Number(savings.saved || 0)) + leftover,
    transferredMonth: previousMonth
  };
  return { state: next, leftover, changed: true };
}

export function updateBudget(state, month, totalBudget, rules = {}) {
  const next = structuredClone(state);
  const current = next.budgets[month] || {
    totalBudget: 0,
    rules: {},
    alerts: { totalHalf: false, categoryHalf: [], overBudget: false }
  };
  const total = Math.max(0, Number(totalBudget) || 0);
  current.totalBudget = Math.round(total * 100) / 100;
  current.alerts ||= { totalHalf: false, categoryHalf: [], overBudget: false };
  current.rules = {};
  Object.entries(rules).forEach(([categoryId, rule]) => {
    const percentage = Math.max(0, Number(rule?.percentage) || 0);
    current.rules[categoryId] = {
      percentage,
      amount: rule?.amount === undefined
        ? Math.round(current.totalBudget * percentage) / 100
        : Math.round(Number(rule.amount) * 100) / 100
    };
  });
  next.budgets[month] = current;
  return next;
}

export function evaluateBudgetAlerts(state, month) {
  const budget = state.budgets?.[month];
  if (!budget || !(Number(budget.totalBudget) > 0)) return [];
  const items = monthTransactions(state, month);
  const spent = items.reduce((total, item) => total + Number(item.amount), 0);
  const alerts = [];
  if (!budget.alerts?.totalHalf && spent / budget.totalBudget >= 0.5) {
    alerts.push({
      type: "total",
      ratio: spent / budget.totalBudget,
      spent,
      budget: budget.totalBudget
    });
  }
  const categoryHalf = new Set(budget.alerts?.categoryHalf || []);
  Object.entries(budget.rules || {}).forEach(([categoryId, rule]) => {
    const category = state.categories.find(item => item.id === categoryId && !item.archived);
    if (!category) return;
    const categoryBudget = Number(rule.amount) || 0;
    const categorySpent = items
      .filter(item => item.categoryId === categoryId)
      .reduce((total, item) => total + Number(item.amount), 0);
    if (
      categoryBudget > 0 &&
      !categoryHalf.has(categoryId) &&
      categorySpent / categoryBudget >= 0.5
    ) {
      alerts.push({
        type: "category",
        categoryId,
        ratio: categorySpent / categoryBudget,
        spent: categorySpent,
        budget: categoryBudget
      });
    }
  });
  return alerts;
}

export function markBudgetAlerts(state, month, alerts) {
  const next = structuredClone(state);
  const budget = next.budgets?.[month];
  if (!budget) return next;
  budget.alerts ||= { totalHalf: false, categoryHalf: [], overBudget: false };
  const categoryHalf = new Set(budget.alerts.categoryHalf || []);
  alerts.forEach(alert => {
    if (alert.type === "total") {
      budget.alerts.totalHalf = true;
      budget.alerts.overBudget = alert.ratio > 1;
    } else if (alert.type === "category") {
      categoryHalf.add(alert.categoryId);
    }
  });
  budget.alerts.categoryHalf = [...categoryHalf];
  return next;
}

export function convertToBase(amount, currency, state) {
  const source = String(currency || state.baseCurrency).toUpperCase();
  const target = String(state.baseCurrency || "HKD").toUpperCase();
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount)) throw new Error("Amount is invalid.");
  if (source === target) return { amount: numericAmount, rate: 1 };
  const key = `${source}-${target}`;
  const rate = Number(state.exchangeRates?.[key]);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error("EXCHANGE_RATE_REQUIRED");
  }
  return { amount: numericAmount * rate, rate };
}
