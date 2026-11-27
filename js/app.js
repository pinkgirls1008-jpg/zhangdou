import {
  addCustomCategory,
  addCustomChannel,
  addTransaction,
  applyMonthRollover,
  archiveCategory,
  budgetStatus,
  convertToBase,
  createDefaultState,
  deleteTransaction,
  evaluateBudgetAlerts,
  localMonthKey,
  markImpulse,
  markBudgetAlerts,
  monthTransactions,
  renameCategory,
  renameChannel,
  setSavingsGoal,
  updateBudget,
  updateTransaction
} from "./model.js";
import {
  buildBudgetSuggestion,
  buildChartData,
  calculateImpulse
} from "./analytics.js";
import { applyLanguage, t } from "./i18n.js";
import {
  checkOcrHealth,
  errorMessageKey,
  OcrRequestError,
  recognizeImage
} from "./ocr.js";
import { renderBarChart, renderLineChart, renderPieChart } from "./charts.js";
import {
  createBackup,
  loadState,
  parseBackup,
  saveState
} from "./storage.js";

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const CHART_COLORS = ["#12664f", "#ef7048", "#d7a82c", "#6f91c5", "#9c7ac4", "#7d9e72", "#b6674e"];
const SOURCE_KEYS = {
  wechat: "wechat",
  alipay: "alipay",
  octopus: "octopus",
  receipt: "receipt",
  screenshot: "screenshot",
  bill: "bill",
  manual: "manual",
  ocr: "screenshot"
};

let state = loadState();
let currentView = "homeView";
let currentPeriod = "day";
let selectedImageFiles = [];
let ocrCandidates = [];
let billCandidates = [];
let editingTransactionId = null;
let savingsHasGoal = false;
let trackImpulse = false;
let knowsRatios = false;
let ocrHealth = { status: "checking" };
let toastTimer = 0;
let healthCheckPromise = null;

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const language = () => state.language || "zh";
const tr = (key, values) => t(language(), key, values);

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function currencyMark(currency = state.baseCurrency) {
  return currency === "CNY" ? "¥" : "HK$";
}

function formatMoney(value, currency = state.baseCurrency) {
  const amount = Number(value) || 0;
  return new Intl.NumberFormat(language() === "en" ? "en-HK" : "zh-HK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount);
}

function withCurrency(value, currency = state.baseCurrency) {
  return `${currencyMark(currency)}${formatMoney(value, currency)}`;
}

function categoryName(category) {
  if (!category) return tr("custom");
  return language() === "en" ? category.nameEn || category.nameZh : category.nameZh || category.nameEn;
}

function channelName(channel) {
  if (!channel) return tr("custom");
  return language() === "en" ? channel.nameEn || channel.nameZh : channel.nameZh || channel.nameEn;
}

function categoryForTransaction(transaction) {
  return state.categories.find(item => item.id === transaction.categoryId);
}

function channelForTransaction(transaction) {
  return state.channels.find(item => item.id === transaction.channelId);
}

function activeCategories() {
  return state.categories.filter(item => !item.archived);
}

function activeChannels() {
  return state.channels.filter(item => !item.archived);
}

function categoryIdByName(value) {
  const normalized = String(value || "").trim().toLocaleLowerCase();
  return state.categories.find(item =>
    !item.archived &&
    (item.nameZh.toLocaleLowerCase() === normalized || item.nameEn.toLocaleLowerCase() === normalized)
  )?.id;
}

function channelIdByName(value) {
  const normalized = String(value || "").trim().toLocaleLowerCase();
  return state.channels.find(item =>
    !item.archived &&
    (item.nameZh.toLocaleLowerCase() === normalized || item.nameEn.toLocaleLowerCase() === normalized)
  )?.id;
}

function ensureCategory(value) {
  const existing = categoryIdByName(value);
  if (existing) return existing;
  const clean = String(value || "").trim();
  if (!clean) throw new Error(tr("categoryRequired"));
  state = addCustomCategory(state, clean, clean);
  return state.categories.at(-1).id;
}

function ensureChannel(value, type = "offline") {
  const existing = channelIdByName(value);
  if (existing) return existing;
  const clean = String(value || "").trim();
  if (!clean) return type === "online" ? "online" : "offline";
  state = addCustomChannel(state, clean, clean, type);
  return state.channels.at(-1).id;
}

function monthLabel(month) {
  const [year, number] = String(month).split("-").map(Number);
  return new Intl.DateTimeFormat(language() === "en" ? "en-HK" : "zh-HK", {
    year: "numeric",
    month: "long"
  }).format(new Date(year, number - 1, 1));
}

function shiftMonth(month, delta) {
  const [year, number] = month.split("-").map(Number);
  return localMonthKey(new Date(year, number - 1 + delta, 1));
}

function formatDateTime(iso) {
  return new Intl.DateTimeFormat(language() === "en" ? "en-HK" : "zh-HK", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(iso));
}

function toLocalInputValue(date) {
  const value = date instanceof Date ? date : new Date(date);
  const pad = number => String(number).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

function anchorForSelectedMonth() {
  const [year, month] = state.selectedMonth.split("-").map(Number);
  const now = new Date();
  const isCurrent = year === now.getFullYear() && month === now.getMonth() + 1;
  return new Date(year, month - 1, isCurrent ? now.getDate() : new Date(year, month, 0).getDate(), 12);
}

function persist() {
  saveState(localStorage, state);
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2500);
}

function translateShell() {
  applyLanguage(document, language());
  document.documentElement.lang = language() === "en" ? "en" : "zh-Hans";
  document.title = language() === "en" ? "Zhangdou — Smart student ledger" : "账豆 — 留学生记账";
  $("#onboardingAppName").textContent = tr("appName");
  $("#onboardingTagline").textContent = tr("appTagline");
  $("#languageTitle").textContent = tr("chooseLanguage");
  $("#languageHelp").textContent = tr("languageHelp");
  $("#setupTitle").textContent = tr("setupTitle");
  $("#currencyLabel").textContent = tr("currencyLabel");
  $("#hkdLabel").textContent = tr("hkd");
  $("#cnyLabel").textContent = tr("cny");
  $("#monthlyBudgetLabel").textContent = tr("monthlyBudget");
  $("#monthlyBudgetHelp").textContent = tr("monthlyBudgetHelp");
  $("#finishSetup").textContent = tr("startUsing");
  $("#skipSetup").textContent = tr("skip");
  $$("#languageSettings [data-language]").forEach(button => {
    button.classList.toggle("active", button.dataset.language === language());
  });
}

function setView(viewId) {
  currentView = viewId;
  $("#toast").classList.remove("show");
  clearTimeout(toastTimer);
  $$(".view").forEach(view => view.classList.toggle("active", view.id === viewId));
  $$(".tab[data-view]").forEach(tab => tab.classList.toggle("active", tab.dataset.view === viewId));
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (viewId === "homeView") renderHome();
  if (viewId === "trendsView") renderTrends();
  if (viewId === "entryView" && !editingTransactionId) resetEntryForm();
  if (viewId === "settingsView") renderSettings();
  if (viewId === "savingsView") renderSavingsSettings();
  if (viewId === "scanView") refreshOcrHealth();
}

function applyBudgetClass(element, status) {
  element.classList.remove(
    "budget-state-purple",
    "budget-state-yellow",
    "budget-state-green",
    "budget-state-black"
  );
  element.classList.add(`budget-state-${status.color}`);
}

function renderHome() {
  const month = state.selectedMonth;
  const items = monthTransactions(state, month);
  const total = items.reduce((sum, item) => sum + Number(item.amount), 0);
  const suggestion = buildBudgetSuggestion(state, month);
  const budget = state.budgets?.[month] || {
    totalBudget: suggestion.totalBudget,
    rules: {},
    alerts: { totalHalf: false, categoryHalf: [], overBudget: false }
  };
  const totalBudget = Number(budget.totalBudget) || suggestion.totalBudget;
  const totalState = budgetStatus(total, totalBudget);
  const remaining = totalBudget - total;
  const impulse = calculateImpulse(state.transactions, state, month);
  const categorySpend = Object.fromEntries(
    state.categories.map(category => [
      category.id,
      items
        .filter(item => item.categoryId === category.id)
        .reduce((sum, item) => sum + Number(item.amount), 0)
    ])
  );
  const top = Object.entries(categorySpend).sort((left, right) => right[1] - left[1])[0];
  const topCategory = top ? state.categories.find(item => item.id === top[0]) : null;

  $("#monthLabel").textContent = monthLabel(month);
  $("#monthPicker").value = month;
  $("#currencyMark").textContent = currencyMark();
  $("#monthTotal").textContent = formatMoney(total);
  $("#totalBudget").textContent = withCurrency(totalBudget);
  $("#budgetRemaining").textContent = remaining >= 0
    ? `${tr("budgetRemaining")} ${withCurrency(remaining)}`
    : `${tr("overBudget")} ${withCurrency(Math.abs(remaining))}`;
  $("#budgetRatio").textContent = tr("budgetUsed", { ratio: Math.round(totalState.ratio * 100) });
  $("#totalBudgetBar").style.width = `${Math.min(100, Math.max(0, totalState.ratio * 100))}%`;
  applyBudgetClass($("#totalBudgetCard"), totalState);

  const pulseGrid = $("#pulseGrid");
  if (state.impulseTracking === "off") {
    pulseGrid.hidden = true;
  } else {
    pulseGrid.hidden = false;
    if (state.impulseTracking === "learning") {
      $("#impulseScore").textContent = "—";
      $("#impulseTrack").style.width = "0%";
      $("#impulseLabel").textContent = tr("impulseLearning");
      $("#impulseAmount").textContent = "—";
      $("#impulseCount").textContent = tr("impulseLearningHint");
    } else {
      $("#impulseScore").textContent = String(impulse.score);
      $("#impulseTrack").style.width = `${impulse.score}%`;
      $("#impulseLabel").textContent = tr(impulse.label);
      $("#impulseAmount").textContent = withCurrency(impulse.amount);
      $("#impulseCount").textContent = [
        tr("impulseCount", { n: impulse.count }),
        tr("impulseFrequency", { value: Math.round(impulse.frequency * 100) })
      ].join(" · ");
    }
  }
  $("#categorySummary").textContent = topCategory && top[1] > 0
    ? tr("topCategory", { category: categoryName(topCategory) })
    : tr("transactionsCount", { n: items.length });
  $("#suggestionTotal").textContent = `${tr("suggestedAmount")} ${withCurrency(suggestion.totalBudget)}`;

  renderCategoryCards(items, budget, suggestion);
  renderAdvice(suggestion, impulse);
  renderRecent(items);
  renderSavings();
}

function renderSavings() {
  const savings = state.savings || { goal: "", target: 0, saved: 0 };
  const goal = String(savings.goal || "").trim();
  const target = Number(savings.target) || 0;
  const saved = Number(savings.saved) || 0;
  const pct = target > 0 ? Math.min(100, Math.max(0, Math.round((saved / target) * 100))) : 0;
  $("#savingsCardTitle").textContent = goal ? `${tr("savingsTitle")} · ${goal}` : tr("savingsTitle");
  if (target > 0) {
    const remaining = Math.max(0, target - saved);
    $("#savingsSubtitle").textContent = remaining > 0
      ? tr("savingsRemaining", { amount: withCurrency(remaining) })
      : tr("savingsDone");
    $("#savingsAmount").textContent = withCurrency(saved);
    $("#savingsBar").style.width = `${pct}%`;
    $("#savingsPercent").textContent = tr("savingsPercent", { pct });
    $("#savingsTargetText").textContent = `${tr("savingsTargetLabel")} ${withCurrency(target)}`;
  } else if (saved > 0) {
    $("#savingsSubtitle").textContent = tr("savingsNoTarget");
    $("#savingsAmount").textContent = withCurrency(saved);
    $("#savingsBar").style.width = "0%";
    $("#savingsPercent").textContent = "";
    $("#savingsTargetText").textContent = "";
  } else {
    $("#savingsSubtitle").textContent = goal ? tr("savingsNoTarget") : tr("savingsEmpty");
    $("#savingsAmount").textContent = "—";
    $("#savingsBar").style.width = "0%";
    $("#savingsPercent").textContent = "";
    $("#savingsTargetText").textContent = "";
  }
}

function renderSavingsSettings() {
  const savings = state.savings || { goal: "", target: 0, saved: 0 };
  $("#settingsSavingsGoal").value = savings.goal || "";
  $("#settingsSavingsTarget").value = savings.target || "";
  $("#settingsSavingsSaved").value = savings.saved || "";
  const pct = savings.target > 0
    ? Math.min(100, Math.max(0, Math.round((savings.saved / savings.target) * 100)))
    : 0;
  $("#savingsSettingsPercent").textContent = savings.target > 0
    ? tr("savingsPercent", { pct })
    : "—";
}

function adjustMonthBudget(month, delta) {
  const budget = state.budgets?.[month] || { totalBudget: 0, rules: {} };
  const current = Number(budget.totalBudget) || 0;
  const rules = Object.fromEntries(
    Object.entries(budget.rules || {}).map(([categoryId, rule]) => [
      categoryId,
      { percentage: Number(rule?.percentage) || 0 }
    ])
  );
  state = updateBudget(state, month, Math.max(0, current + delta), rules);
}

function applyMonthlyBudget(month) {
  if (!(Number(state.monthlyBudget) > 0)) return;
  if (month < localMonthKey(new Date())) return;
  if (Number(state.budgets?.[month]?.totalBudget) > 0) return;
  const rules = state.learnedRatios
    ? Object.fromEntries(
        Object.entries(state.learnedRatios).map(([categoryId, percentage]) => [
          categoryId,
          { percentage: Number(percentage) || 0 }
        ])
      )
    : {};
  state = updateBudget(state, month, state.monthlyBudget, rules);
  persist();
}

function completeImpulseLearning() {
  if (state.impulseTracking !== "learning" || !state.learningStartMonth) return;
  const currentMonth = localMonthKey(new Date());
  if (currentMonth <= state.learningStartMonth) return;
  const items = monthTransactions(state, state.learningStartMonth);
  const totals = new Map();
  items.forEach(item => {
    totals.set(item.categoryId, (totals.get(item.categoryId) || 0) + Number(item.amount));
  });
  const grand = [...totals.values()].reduce((sum, amount) => sum + amount, 0);
  if (grand <= 0) return;
  const learned = {};
  totals.forEach((amount, categoryId) => {
    learned[categoryId] = Math.round((amount / grand) * 1000) / 10;
  });
  state.learnedRatios = learned;
  state.impulseTracking = "on";
  const budget = state.budgets?.[currentMonth];
  const totalBudget = Number(budget?.totalBudget) || 0;
  if (totalBudget > 0) {
    const rules = Object.fromEntries(
      Object.entries(learned).map(([categoryId, percentage]) => [categoryId, { percentage }])
    );
    state = updateBudget(state, currentMonth, totalBudget, rules);
  }
  persist();
}

function categoryAllocation(month, categoryId) {
  const suggestion = buildBudgetSuggestion(state, month);
  const budget = state.budgets?.[month] || { totalBudget: suggestion.totalBudget, rules: {} };
  const totalBudget = Number(budget.totalBudget) || suggestion.totalBudget;
  const learned = Number(state.learnedRatios?.[categoryId]);
  const known = Number(budget.rules?.[categoryId]?.percentage);
  const ratio = Number.isFinite(learned) && learned > 0
    ? learned
    : Number.isFinite(known) && known > 0
      ? known
      : (suggestion.percentages?.[categoryId] || 0);
  return Math.round((totalBudget * ratio) / 100 * 100) / 100;
}

function categorySpent(month, categoryId) {
  return monthTransactions(state, month)
    .filter(item => item.categoryId === categoryId)
    .reduce((sum, item) => sum + Number(item.amount), 0);
}

function renderCategoryCards(items, budget, suggestion) {
  const cards = activeCategories().map(category => {
    const spent = items
      .filter(item => item.categoryId === category.id)
      .reduce((sum, item) => sum + Number(item.amount), 0);
    const configuredRule = budget.rules?.[category.id];
    const categoryBudget = Number(configuredRule?.amount || suggestion.amounts[category.id] || 0);
    if (categoryBudget <= 0 && spent <= 0) return "";
    const status = budgetStatus(spent, categoryBudget);
    const allocation = categoryAllocation(state.selectedMonth, category.id);
    const impulseOver = state.impulseTracking === "on" && allocation > 0 && spent > allocation;
    return `
      <article class="category-card budget-state-${status.color}${impulseOver ? " is-impulse" : ""}">
        <div class="category-title">
          <span class="category-icon" style="color:${escapeHtml(category.color)}">${escapeHtml(category.icon)}</span>
          ${escapeHtml(categoryName(category))}
        </div>
        <strong class="category-spent">${withCurrency(spent)}</strong>
        <div class="category-meta">
          <span>${escapeHtml(tr("budgetOf", { amount: withCurrency(categoryBudget) }))}</span>
          <span>${status.ratio > 1 ? escapeHtml(tr("overBudget")) : escapeHtml(tr("budgetUsed", { ratio: Math.round(status.ratio * 100) }))}</span>
        </div>
        <div class="category-mini-bar"><i style="width:${Math.min(100, Math.max(0, status.ratio * 100))}%"></i></div>
      </article>
    `;
  }).filter(Boolean);
  $("#categoryCards").innerHTML = cards.join("") ||
    `<div class="empty-state">${escapeHtml(tr("noRecords"))}</div>`;
}

function renderAdvice(suggestion, impulse) {
  const advice = suggestion.adviceCodes?.length
    ? suggestion.adviceCodes.map(item => tr(item.key, {
        currency: currencyMark(),
        ...item.values
      }))
    : [...suggestion.explanations];
  if (impulse.score >= 70) advice.push(tr("high"));
  if (!advice.length) advice.push(tr("seasonalOne"));
  $("#adviceList").innerHTML = advice.map(text =>
    `<div class="advice-item">${escapeHtml(text)}</div>`
  ).join("");
}

function renderRecent(items) {
  const list = $("#recentList");
  if (!items.length) {
    list.innerHTML = `<div class="empty-state">${escapeHtml(tr("noRecords"))}</div>`;
    return;
  }
  list.innerHTML = items.slice(0, 8).map(item => {
    const category = categoryForTransaction(item);
    const channel = channelForTransaction(item);
    const label = category ? categoryName(category) : item.categoryNameSnapshot;
    const channelValue = channel ? channelName(channel) : item.channelNameSnapshot;
    const original = item.originalCurrency && item.originalCurrency !== state.baseCurrency
      ? ` · ${tr("originalAmount", { amount: `${item.originalCurrency} ${formatMoney(item.originalAmount, item.originalCurrency)}` })}`
      : "";
    const impulseClass = item.isImpulse ? "is-impulse" : "";
    const cancelButton = item.isImpulse
      ? `<button type="button" data-cancel-impulse="${escapeHtml(item.id)}">${escapeHtml(tr("cancelImpulse"))}</button>`
      : "";
    return `
      <article class="transaction-row ${impulseClass}">
        <div class="transaction-icon" style="color:${escapeHtml(category?.color || "#12664f")}">${escapeHtml(category?.icon || "账")}</div>
        <div class="transaction-main">
          <strong>${escapeHtml(item.note || label)}</strong>
          <small>${escapeHtml(label)} · ${escapeHtml(channelValue)} · ${escapeHtml(formatDateTime(item.occurredAt))}${escapeHtml(original)}</small>
        </div>
        <div class="transaction-side">
          <strong>${withCurrency(item.amount, item.currency)}</strong>
          <div class="row-actions">
            ${cancelButton}
            <button type="button" data-edit-id="${escapeHtml(item.id)}">${escapeHtml(tr("edit"))}</button>
            <button type="button" data-delete-id="${escapeHtml(item.id)}">${escapeHtml(tr("delete"))}</button>
          </div>
        </div>
      </article>
    `;
  }).join("");
}

function renderTrends() {
  const anchor = anchorForSelectedMonth();
  const spending = buildChartData(state.transactions, currentPeriod, anchor);
  const impulse = calculateImpulse(state.transactions, state, state.selectedMonth);
  $("#trendMonthLabel").textContent = monthLabel(state.selectedMonth);
  $("#trendMonthPicker").value = state.selectedMonth;
  $("#pieRangeLabel").textContent = tr(
    currentPeriod === "day"
      ? "periodDay"
      : currentPeriod === "week"
        ? "periodWeek"
        : currentPeriod === "year"
          ? "periodYear"
          : "periodMonth"
  );
  $("#pieTotal").textContent = withCurrency(spending.total);
  $("#trendTotal").textContent = withCurrency(spending.total);
  $("#impulseTrendScore").textContent = `${impulse.score} / 100`;
  $("#impulseTrendNote").textContent = tr(impulse.label);
  $("#impulseShareNote").textContent = `${tr("impulseAmount")} ${withCurrency(impulse.amount)}`;
  $("#impulseCategoryNote").textContent = tr("impulseCount", { n: impulse.count });

  const pieSlices = spending.pie.map(item => {
    const category = state.categories.find(entry => entry.id === item.categoryId);
    return {
      ...item,
      label: categoryName(category) || item.name,
      color: category?.color
    };
  });
  renderPieChart($("#spendingPie"), pieSlices, {
    colors: pieSlices.map(item => state.categories.find(category => category.id === item.categoryId)?.color),
    centerLabel: withCurrency(spending.total, state.baseCurrency),
    emptyLabel: tr("noChartData")
  });
  renderPieLegend($("#spendingPieLegend"), pieSlices);

  const [trendYear, trendMonth] = state.selectedMonth.split("-").map(Number);
  const spendingBars = [];
  for (let offset = 11; offset >= 0; offset -= 1) {
    const date = new Date(trendYear, trendMonth - 1 - offset, 1);
    const key = localMonthKey(date);
    const monthlyTotal = state.transactions
      .filter(item => localMonthKey(new Date(item.occurredAt)) === key)
      .reduce((sum, item) => sum + Number(item.amount), 0);
    spendingBars.push({
      label: language() === "en"
        ? new Intl.DateTimeFormat("en", { month: "short" }).format(date)
        : `${date.getMonth() + 1}月`,
      amount: Math.round(monthlyTotal * 100) / 100
    });
  }
  renderBarChart($("#spendingLine"), spendingBars, { emptyLabel: tr("noChartData") });

  const impulseHistory = [];
  const [year, monthNumber] = state.selectedMonth.split("-").map(Number);
  for (let offset = 5; offset >= 0; offset -= 1) {
    const date = new Date(year, monthNumber - 1 - offset, 1);
    const key = localMonthKey(date);
    impulseHistory.push({
      label: language() === "en" ? new Intl.DateTimeFormat("en", { month: "short" }).format(date) : `${date.getMonth() + 1}月`,
      amount: calculateImpulse(state.transactions, state, key).score
    });
  }
  renderLineChart($("#impulseLine"), impulseHistory, { emptyLabel: tr("noChartData") });

  const regular = Math.max(0, spending.total - impulse.amount);
  const shareSlices = [
    { categoryId: "impulse", label: tr("impulseAmount"), amount: impulse.amount, percentage: spending.total ? Math.round((impulse.amount / spending.total) * 1000) / 10 : 0, color: "#ef7048" },
    { categoryId: "regular", label: tr("monthSpent"), amount: regular, percentage: spending.total ? Math.round((regular / spending.total) * 1000) / 10 : 0, color: "#12664f" }
  ].filter(item => item.amount > 0);
  renderPieChart($("#impulseSharePie"), shareSlices, {
    centerLabel: `${Math.round(impulse.share * 100)}%`,
    emptyLabel: tr("noChartData")
  });
  renderPieLegend($("#impulseShareLegend"), shareSlices);

  const impulseCategoryTotals = new Map();
  impulse.items
    .filter(item => item.isImpulse)
    .forEach(item => {
      const transaction = item.transaction;
      impulseCategoryTotals.set(
        transaction.categoryId,
        (impulseCategoryTotals.get(transaction.categoryId) || 0) + transaction.amount
      );
    });
  const impulseTotal = [...impulseCategoryTotals.values()].reduce((sum, amount) => sum + amount, 0);
  const impulseCategories = [...impulseCategoryTotals.entries()].map(([categoryId, amount]) => {
    const category = state.categories.find(item => item.id === categoryId);
    return {
      categoryId,
      label: categoryName(category) || categoryId,
      amount,
      percentage: impulseTotal ? Math.round((amount / impulseTotal) * 1000) / 10 : 0,
      color: category?.color
    };
  }).sort((left, right) => right.amount - left.amount);
  renderPieChart($("#impulseCategoryPie"), impulseCategories, {
    colors: impulseCategories.map(item => item.color),
    centerLabel: withCurrency(impulse.amount),
    emptyLabel: tr("noChartData")
  });
  renderPieLegend($("#impulseCategoryLegend"), impulseCategories);
}

function renderPieLegend(element, slices) {
  element.innerHTML = slices.length
    ? slices.map((slice, index) => `
        <div class="legend-row">
          <i style="background:${escapeHtml(slice.color || CHART_COLORS[index % CHART_COLORS.length])}"></i>
          <span>${escapeHtml(slice.label)}</span>
          <strong>${escapeHtml(tr("percentageAmount", {
            percentage: slice.percentage,
            amount: withCurrency(slice.amount)
          }))}</strong>
        </div>
      `).join("")
    : `<div class="empty-state">${escapeHtml(tr("noChartData"))}</div>`;
}

function resetEntryForm() {
  editingTransactionId = null;
  $("#entryTitle").textContent = tr("addExpense");
  $("#entrySubtitle").textContent = `${tr("currencyLabel")} ${state.baseCurrency}`;
  $("#amountInput").value = "";
  $("#dateInput").value = toLocalInputValue(new Date());
  const firstCategory = activeCategories()[0];
  $("#categoryInput").value = firstCategory ? categoryName(firstCategory) : "";
  const offline = activeChannels().find(item => item.type === "offline") || activeChannels()[0];
  $("#channelInput").value = offline?.id || "offline";
  $("#noteInput").value = "";
  $("#entryCurrency").textContent = currencyMark();
  $("#cancelEdit").hidden = true;
  renderFormOptions();
}

function renderFormOptions() {
  $("#categoryOptions").innerHTML = activeCategories().map(category =>
    `<option value="${escapeHtml(categoryName(category))}"></option>`
  ).join("");
  const previous = $("#channelInput").value;
  $("#channelInput").innerHTML = activeChannels().map(channel =>
    `<option value="${escapeHtml(channel.id)}">${escapeHtml(channelName(channel))} · ${escapeHtml(channel.type === "online" ? tr("online") : tr("offline"))}</option>`
  ).join("");
  if (activeChannels().some(channel => channel.id === previous)) $("#channelInput").value = previous;
}

function editTransaction(id) {
  const transaction = state.transactions.find(item => item.id === id);
  if (!transaction) return;
  editingTransactionId = id;
  const category = categoryForTransaction(transaction);
  $("#entryTitle").textContent = tr("editExpense");
  $("#entrySubtitle").textContent = `${tr("currencyLabel")} ${state.baseCurrency}`;
  $("#amountInput").value = transaction.amount;
  $("#dateInput").value = toLocalInputValue(new Date(transaction.occurredAt));
  $("#categoryInput").value = category ? categoryName(category) : transaction.categoryNameSnapshot;
  $("#channelInput").value = transaction.channelId;
  $("#noteInput").value = transaction.note;
  $("#entryCurrency").textContent = currencyMark();
  $("#cancelEdit").hidden = false;
  setView("entryView");
}

function handleEntrySubmit(event) {
  event.preventDefault();
  try {
    const amount = Number($("#amountInput").value);
    const occurredAt = new Date($("#dateInput").value);
    if (!Number.isFinite(amount) || amount <= 0 || Number.isNaN(occurredAt.getTime())) {
      throw new Error(tr("invalidExpense"));
    }
    const categoryId = ensureCategory($("#categoryInput").value);
    const draft = {
      amount,
      occurredAt: occurredAt.toISOString(),
      categoryId,
      channelId: $("#channelInput").value || "offline",
      note: $("#noteInput").value.trim(),
      source: editingTransactionId
        ? state.transactions.find(item => item.id === editingTransactionId)?.source
        : "manual"
    };
    if (editingTransactionId) {
      state = updateTransaction(state, editingTransactionId, draft);
    } else {
      state = addTransaction(state, draft);
    }
    persist();
    if (!editingTransactionId && state.impulseTracking === "on") {
      const addedId = state.transactions[state.transactions.length - 1]?.id;
      const txnMonth = localMonthKey(occurredAt);
      const allocation = categoryAllocation(txnMonth, categoryId);
      const spent = categorySpent(txnMonth, categoryId);
      if (addedId && allocation > 0 && spent > allocation) {
        const category = state.categories.find(item => item.id === categoryId);
        if (window.confirm(tr("impulseConfirm", { category: categoryName(category) }))) {
          state = markImpulse(state, addedId, true);
          persist();
        }
      }
    }
    const month = localMonthKey(occurredAt);
    const alerts = alertStateForMonth(month);
    const savedCategory = state.categories.find(item => item.id === categoryId);
    renderAll();
    setView("homeView");
    showToast(tr("savedMessage", { category: categoryName(savedCategory) }));
    if (alerts.length) openBudgetAlert(alerts);
    editingTransactionId = null;
  } catch (error) {
    showToast(error.message || tr("invalidExpense"));
  }
}

function alertStateForMonth(month) {
  const alerts = evaluateBudgetAlerts(state, month);
  if (!alerts.length) return [];
  state = markBudgetAlerts(state, month, alerts);
  persist();
  return alerts;
}

function openBudgetAlert(alerts) {
  const body = alerts.map(alert => {
    const ratio = Math.round(alert.ratio * 100);
    const remaining = Math.max(0, alert.budget - alert.spent);
    if (alert.type === "total") {
      return `<p>${escapeHtml(tr("halfAlertTotal", {
        ratio,
        remaining: withCurrency(remaining)
      }))}</p>`;
    }
    const category = state.categories.find(item => item.id === alert.categoryId);
    return `<p>${escapeHtml(tr("halfAlertCategory", {
      category: categoryName(category),
      ratio,
      remaining: withCurrency(remaining)
    }))}</p>`;
  }).join("");
  $("#budgetAlertBody").innerHTML = body;
  $("#budgetAlert").hidden = false;
}

function renderSettings() {
  const month = state.selectedMonth;
  const suggestion = buildBudgetSuggestion(state, month);
  const budget = state.budgets?.[month];
  $("#settingsTotalBudget").value = budget?.totalBudget || suggestion.totalBudget || "";
  const rules = budget?.rules || Object.fromEntries(
    activeCategories().map(category => [
      category.id,
      {
        percentage: suggestion.percentages[category.id] || category.budgetPercentage || 0,
        amount: suggestion.amounts[category.id] || 0
      }
    ])
  );
  $("#budgetRatioInputs").innerHTML = activeCategories().map(category => `
    <label class="ratio-input">
      <span><span class="category-dot-inline" style="background:${escapeHtml(category.color)}"></span>${escapeHtml(categoryName(category))}</span>
      <input type="number" min="0" max="100" step="0.1" data-budget-category="${escapeHtml(category.id)}" value="${Number(rules[category.id]?.percentage || 0)}" aria-label="${escapeHtml(categoryName(category))}">
    </label>
  `).join("");
  updateBudgetRatioTotal();
  $("#ocrTokenInput").value = state.ocrToken || "";
  const foreignCurrency = state.baseCurrency === "HKD" ? "CNY" : "HKD";
  const rateKey = `${foreignCurrency}-${state.baseCurrency}`;
  $("#exchangeRateLabel").textContent = tr("exchangeRateLabel", { from: foreignCurrency });
  $("#exchangeRateSuffix").textContent = tr("exchangeRateSuffix", { to: state.baseCurrency });
  $("#exchangeRateInput").value = state.exchangeRates?.[rateKey] || "";
  $("#categoryManageList").innerHTML = activeCategories().map(category => `
    <div class="manage-row">
      <input class="manage-name-input" type="text" maxlength="24" data-category-name="${escapeHtml(category.id)}" value="${escapeHtml(categoryName(category))}" aria-label="${escapeHtml(tr("category"))}">
      <button type="button" data-rename-category="${escapeHtml(category.id)}">${escapeHtml(tr("save"))}</button>
      <button type="button" data-archive-category="${escapeHtml(category.id)}">${escapeHtml(tr("delete"))}</button>
    </div>
  `).join("");
  $("#channelManageList").innerHTML = activeChannels().map(channel => `
    <div class="manage-row">
      <input class="manage-name-input" type="text" maxlength="24" data-channel-name="${escapeHtml(channel.id)}" value="${escapeHtml(channelName(channel))}" aria-label="${escapeHtml(tr("channel"))}">
      <button type="button" data-rename-channel="${escapeHtml(channel.id)}">${escapeHtml(tr("save"))}</button>
    </div>
  `).join("");
  $$("#impulseSettings [data-impulse]").forEach(button => {
    const active = button.dataset.impulse === "off"
      ? state.impulseTracking === "off"
      : state.impulseTracking !== "off";
    button.classList.toggle("active", active);
  });
  const impulseHint = $("#impulseSettingsHint");
  if (state.impulseTracking === "learning") {
    impulseHint.hidden = false;
    impulseHint.textContent = tr("impulseLearning");
  } else if (state.impulseTracking === "on") {
    impulseHint.hidden = false;
    impulseHint.textContent = tr("trackImpulseHelp");
  } else {
    impulseHint.hidden = true;
  }
}

function updateBudgetRatioTotal() {
  const total = $$("#budgetRatioInputs input").reduce(
    (sum, input) => sum + (Number(input.value) || 0),
    0
  );
  const element = $("#budgetRatioTotal");
  element.textContent = tr("ratioTotal", { value: Math.round(total * 10) / 10 });
  element.style.color = Math.abs(total - 100) < 0.1 ? "var(--jade)" : "var(--danger)";
  return total;
}

function handleBudgetSubmit(event) {
  event.preventDefault();
  const totalBudget = Number($("#settingsTotalBudget").value);
  const rules = {};
  $$("#budgetRatioInputs input").forEach(input => {
    rules[input.dataset.budgetCategory] = { percentage: Number(input.value) || 0 };
  });
  const ratio = Object.values(rules).reduce((sum, rule) => sum + rule.percentage, 0);
  if (Math.abs(ratio - 100) >= 0.1) {
    showToast(tr("budgetRatioInvalid"));
    return;
  }
  state = updateBudget(state, state.selectedMonth, totalBudget, rules);
  persist();
  renderAll();
  showToast(tr("budgetSaved"));
}

function renderAll() {
  applyMonthlyBudget(state.selectedMonth);
  translateShell();
  updateOcrStatus();
  renderHome();
  renderSavingsSettings();
  renderSettings();
  renderFormOptions();
  if (currentView === "trendsView") renderTrends();
}

async function refreshOcrHealth() {
  if (healthCheckPromise) return healthCheckPromise;
  ocrHealth = { status: "checking" };
  updateOcrStatus();
  healthCheckPromise = checkOcrHealth().then(result => {
    ocrHealth = result;
    updateOcrStatus();
    return result;
  }).finally(() => {
    healthCheckPromise = null;
  });
  return healthCheckPromise;
}

function updateOcrStatus() {
  const ready = ocrHealth.status === "ready";
  const configured = ocrHealth.status === "configured";
  const unavailable = ocrHealth.status === "unavailable";
  $("#topbarOcrStatus").classList.toggle("is-ready", ready);
  $("#topbarOcrStatus").classList.toggle("is-unavailable", unavailable);
  $("#topbarOcrStatus span").textContent = ready
    ? tr("ocrReady")
    : configured
      ? tr("ocrConfigured")
    : unavailable
      ? tr("ocrUnavailable")
      : tr("ocrChecking");
  $("#ocrServiceCard").classList.toggle("is-ready", ready);
  $("#ocrServiceCard").classList.toggle("is-unavailable", unavailable);
  $("#ocrStatusTitle").textContent = ready
    ? tr("ocrReady")
    : configured
      ? tr("ocrConfigured")
    : unavailable
      ? tr("ocrUnavailable")
      : tr("ocrChecking");
  $("#ocrStatusText").textContent = ready || configured
    ? `${ocrHealth.provider || "OCR"} · ${ocrHealth.version || ""}`
    : unavailable
      ? tr("ocrUnavailableHelp")
      : "";
}

function validImageFile(file) {
  const imageExtension = /\.(png|jpe?g|heic|heif|webp)$/i.test(file.name || "");
  return (String(file.type || "").startsWith("image/") || imageExtension) &&
    file.size > 0 &&
    file.size <= MAX_IMAGE_BYTES;
}

function handleImageSelection(event) {
  const additions = [...(event.target.files || [])].filter(validImageFile);
  const seen = new Set(selectedImageFiles.map(file => `${file.name}:${file.size}:${file.lastModified}`));
  selectedImageFiles = [
    ...selectedImageFiles,
    ...additions.filter(file => !seen.has(`${file.name}:${file.size}:${file.lastModified}`))
  ].slice(0, 12);
  $("#imageFileList").innerHTML = selectedImageFiles.map(file =>
    `<span class="file-chip">${escapeHtml(file.name)} · ${(file.size / 1024 / 1024).toFixed(1)} MB</span>`
  ).join("");
  $("#recognizeButton").disabled = selectedImageFiles.length === 0;
  ocrCandidates = [];
  $("#ocrReviewPanel").hidden = true;
  $("#ocrProcessStatus").hidden = true;
  event.target.value = "";
}

async function recognizeSelectedImages() {
  if (!selectedImageFiles.length) return;
  const button = $("#recognizeButton");
  button.disabled = true;
  button.textContent = tr("recognizing");
  $("#ocrProcessStatus").hidden = false;
  $("#ocrProcessStatus").classList.remove("is-error");
  const rawTexts = [];
  const transactions = [];
  try {
    for (let index = 0; index < selectedImageFiles.length; index += 1) {
      $("#ocrProcessStatus").textContent = `${tr("recognizing")} ${index + 1}/${selectedImageFiles.length}`;
      const result = await recognizeImage(selectedImageFiles[index], state.ocrToken || "");
      rawTexts.push(result.text || "");
      transactions.push(...(result.transactions || []));
    }
    ocrCandidates = transactions.map(normalizeCandidate);
    ocrHealth = { ...ocrHealth, status: "ready" };
    updateOcrStatus();
    $("#ocrRawText").textContent = rawTexts.filter(Boolean).join("\n\n---\n\n");
    renderCandidates(ocrCandidates, $("#ocrCandidates"), "ocr");
    $("#ocrReviewPanel").hidden = false;
    $("#ocrProcessStatus").textContent = ocrCandidates.length
      ? tr("ocrComplete")
      : tr("ocrEmpty");
  } catch (error) {
    const message = error instanceof OcrRequestError
      ? tr(errorMessageKey(error.code))
      : error.message || tr("serverError");
    $("#ocrProcessStatus").classList.add("is-error");
    $("#ocrProcessStatus").textContent = message;
    if (!(error instanceof OcrRequestError) || !["ACCESS_TOKEN_INVALID"].includes(error.code)) {
      ocrHealth = { ...ocrHealth, status: "unavailable" };
      updateOcrStatus();
    }
  } finally {
    button.disabled = false;
    button.textContent = tr("recognizeSelected");
  }
}

function normalizeCandidate(item) {
  const category = state.categories.find(entry => entry.id === item.categoryHint);
  const channel = state.channels.find(entry => entry.id === item.channelHint);
  return {
    ...item,
    createdAt: item.occurredAt || new Date().toISOString(),
    amount: Number(item.amount) || 0,
    currency: String(item.currency || state.baseCurrency).toUpperCase(),
    merchant: item.merchant || "",
    categoryName: categoryName(category) || categoryName(activeCategories()[0]),
    channelId: channel?.id || (item.channelHint === "online" ? "online" : "offline"),
    selected: true,
    importKey: item.importKey || `${item.sourceApp || "ocr"}|${item.amount}|${item.occurredAt}|${item.merchant}`
  };
}

function renderCandidates(candidates, container, kind) {
  if (!candidates.length) {
    container.innerHTML = `<div class="empty-state">${escapeHtml(tr("ocrEmpty"))}</div>`;
    if (kind === "ocr") $("#ocrReviewCount").textContent = "0";
    return;
  }
  if (kind === "ocr") {
    const selected = candidates.filter(item => item.selected).length;
    $("#ocrReviewCount").textContent = `${selected} / ${candidates.length}`;
  }
  container.innerHTML = candidates.map((candidate, index) => `
    <article class="candidate-card ${candidate.selected ? "" : "is-unchecked"}" data-candidate-index="${index}" data-candidate-kind="${kind}">
      <div class="candidate-head">
        <label class="candidate-check">
          <input type="checkbox" data-candidate-field="selected" ${candidate.selected ? "checked" : ""}>
          ${escapeHtml(tr("include"))}
        </label>
        <span class="confidence">${escapeHtml(tr("confidence", {
          value: Math.round((Number(candidate.confidence) || 0) * 100)
        }))}</span>
      </div>
      <label>
        ${escapeHtml(tr("amount"))} · ${escapeHtml(candidate.currency)}
        <input class="candidate-amount" type="number" inputmode="decimal" min="0.01" step="0.01" data-candidate-field="amount" value="${Number(candidate.amount).toFixed(2)}">
      </label>
      <div class="candidate-grid">
        <label>
          ${escapeHtml(tr("category"))}
          <input type="text" list="categoryOptions" autocomplete="off" data-candidate-field="categoryName" value="${escapeHtml(candidate.categoryName)}">
        </label>
        <label>
          ${escapeHtml(tr("channel"))}
          <select data-candidate-field="channelId">
            ${activeChannels().map(channel => `<option value="${escapeHtml(channel.id)}" ${candidate.channelId === channel.id ? "selected" : ""}>${escapeHtml(channelName(channel))}</option>`).join("")}
          </select>
        </label>
        <label>
          ${escapeHtml(tr("time"))}
          <input type="datetime-local" data-candidate-field="occurredAt" value="${escapeHtml(toLocalInputValue(candidate.occurredAt))}">
        </label>
        <label>
          ${escapeHtml(tr("note"))}
          <input type="text" maxlength="80" data-candidate-field="merchant" value="${escapeHtml(candidate.merchant)}">
        </label>
      </div>
    </article>
  `).join("");
}

function updateCandidate(event) {
  const field = event.target.dataset.candidateField;
  if (!field) return;
  const card = event.target.closest("[data-candidate-index]");
  const kind = card.dataset.candidateKind;
  const index = Number(card.dataset.candidateIndex);
  const list = kind === "ocr" ? ocrCandidates : billCandidates;
  const candidate = list[index];
  if (!candidate) return;
  if (field === "selected") {
    candidate.selected = event.target.checked;
    card.classList.toggle("is-unchecked", !candidate.selected);
    if (kind === "ocr") {
      $("#ocrReviewCount").textContent = `${list.filter(item => item.selected).length} / ${list.length}`;
    }
  } else if (field === "amount") {
    candidate.amount = Number(event.target.value);
  } else if (field === "occurredAt") {
    const value = new Date(event.target.value);
    if (!Number.isNaN(value.getTime())) candidate.occurredAt = value.toISOString();
  } else {
    candidate[field] = event.target.value;
  }
}

async function handleBillFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const status = $("#billProcessStatus");
  status.hidden = false;
  status.classList.remove("is-error");
  status.textContent = tr("billReading");
  try {
    const body = new FormData();
    body.append("bill", file, file.name);
    const headers = {};
    if (state.ocrToken) headers["X-Zhangdou-Token"] = state.ocrToken;
    const response = await fetch("/api/bill/extract", {
      method: "POST",
      body,
      headers
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.ok) {
      throw new OcrRequestError(
        payload.error?.code || "OCR_SERVER_ERROR",
        payload.error?.message || tr("serverError"),
        response.status,
        Boolean(payload.error?.retryable)
      );
    }
    billCandidates = (payload.transactions || []).map(normalizeCandidate);
    renderCandidates(billCandidates, $("#billCandidates"), "bill");
    $("#billReviewPanel").hidden = false;
    status.textContent = billCandidates.length
      ? tr("billRows", { n: billCandidates.length })
      : tr("billEmpty");
  } catch (error) {
    status.classList.add("is-error");
    status.textContent = error instanceof OcrRequestError
      ? tr(errorMessageKey(error.code))
      : error.message || tr("serverError");
  } finally {
    event.target.value = "";
  }
}

function importCandidates(kind) {
  const list = kind === "ocr" ? ocrCandidates : billCandidates;
  const selected = list.filter(item => item.selected);
  if (!selected.length) {
    showToast(tr("ocrEmpty"));
    return;
  }
  const existingKeys = new Set(
    state.transactions.map(item => item.importKey).filter(Boolean)
  );
  let imported = 0;
  let duplicates = 0;
  let exchangeRateMissing = 0;
  let affectedMonth = state.selectedMonth;
  selected.forEach(candidate => {
    if (candidate.importKey && existingKeys.has(candidate.importKey)) {
      duplicates += 1;
      return;
    }
    try {
      const conversion = convertToBase(candidate.amount, candidate.currency, state);
      const categoryId = ensureCategory(candidate.categoryName);
      const channelId = activeChannels().some(item => item.id === candidate.channelId)
        ? candidate.channelId
        : ensureChannel(candidate.channelId, candidate.channelHint);
      state = addTransaction(state, {
        amount: conversion.amount,
        originalAmount: candidate.amount,
        originalCurrency: candidate.currency,
        exchangeRate: conversion.rate,
        occurredAt: candidate.occurredAt,
        categoryId,
        channelId,
        note: candidate.merchant,
        source: kind === "ocr" ? "screenshot" : "bill",
        sourceApp: candidate.sourceApp,
        importKey: candidate.importKey
      });
      existingKeys.add(candidate.importKey);
      affectedMonth = localMonthKey(new Date(candidate.occurredAt));
      imported += 1;
    } catch (error) {
      if (error.message === "EXCHANGE_RATE_REQUIRED") {
        exchangeRateMissing += 1;
      }
      console.warn("Candidate import failed", error);
    }
  });
  const alerts = alertStateForMonth(affectedMonth);
  persist();
  renderAll();
  if (imported > 0 && exchangeRateMissing === 0) {
    if (kind === "ocr") {
      ocrCandidates = [];
      selectedImageFiles = [];
      $("#imageFileList").innerHTML = "";
      $("#galleryInput").value = "";
      $("#cameraInput").value = "";
      $("#ocrReviewPanel").hidden = true;
    } else {
      billCandidates = [];
      $("#billReviewPanel").hidden = true;
    }
    setView("homeView");
  }
  showToast([
    tr("imported", { n: imported }),
    duplicates ? tr("duplicateSkipped", { n: duplicates }) : "",
    exchangeRateMissing ? tr("exchangeRateRequired") : ""
  ].filter(Boolean).join(" · "));
  if (alerts.length) openBudgetAlert(alerts);
}

function exportBackup() {
  const blob = new Blob(
    [JSON.stringify(createBackup(state), null, 2)],
    { type: "application/json" }
  );
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `zhangdou-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 500);
  showToast(tr("backupExported"));
}

async function restoreBackup(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!window.confirm(tr("restoreConfirm"))) {
    event.target.value = "";
    return;
  }
  try {
    const existingToken = state.ocrToken;
    state = parseBackup(await file.text());
    state.ocrToken = existingToken || "";
    persist();
    renderAll();
    showToast(tr("restoreSuccess"));
  } catch (error) {
    showToast(error.message || tr("serverError"));
  } finally {
    event.target.value = "";
  }
}

function prepareSetupStep() {
  const radio = document.querySelector(`input[name="baseCurrency"][value="${state.baseCurrency}"]`);
  if (radio) radio.checked = true;
  const currentMonthBudget = state.budgets?.[localMonthKey(new Date())]?.totalBudget;
  $("#setupBudget").value = currentMonthBudget ? String(currentMonthBudget) : "";
  const savings = state.savings || { goal: "", target: 0, saved: 0 };
  savingsHasGoal = Boolean(savings.goal || savings.target > 0);
  $("#savingsGoalName").value = savings.goal || "";
  $("#savingsTarget").value = savings.target ? String(savings.target) : "";
  $$("#setupSavingsChoice button").forEach(button =>
    button.classList.toggle("active", button.dataset.setupSavings === (savingsHasGoal ? "yes" : "no"))
  );
  $("#setupSavingsGoalField").hidden = !savingsHasGoal;
  trackImpulse = state.impulseTracking !== "off";
  knowsRatios = state.knowsRatios;
  $$("#setupImpulseChoice button").forEach(button =>
    button.classList.toggle("active", button.dataset.setupImpulse === (trackImpulse ? "yes" : "no"))
  );
  $$("#setupRatiosChoice button").forEach(button =>
    button.classList.toggle("active", button.dataset.setupRatios === (knowsRatios ? "yes" : "no"))
  );
  $("#setupRatiosField").hidden = !trackImpulse;
}

function completeOnboarding(withBudget) {
  const currency = document.querySelector('input[name="baseCurrency"]:checked')?.value || "HKD";
  const budget = withBudget ? Number($("#setupBudget").value) || 0 : 0;
  state.baseCurrency = currency;
  state.onboardingComplete = true;
  state.selectedMonth ||= localMonthKey(new Date());
  if (budget > 0) {
    state.monthlyBudget = budget;
    const suggestion = buildBudgetSuggestion(state, state.selectedMonth);
    const rules = Object.fromEntries(
      activeCategories().map(category => [
        category.id,
        { percentage: suggestion.percentages[category.id] || category.budgetPercentage || 0 }
      ])
    );
    state = updateBudget(state, state.selectedMonth, budget, rules);
  }
  const currentSavings = state.savings || { goal: "", target: 0, saved: 0 };
  const goal = savingsHasGoal ? String($("#savingsGoalName").value || "").trim() : "";
  const target = savingsHasGoal ? Number($("#savingsTarget").value) || 0 : 0;
  state = setSavingsGoal(state, { goal, target, saved: currentSavings.saved });
  if (!trackImpulse) {
    state.impulseTracking = "off";
  } else if (knowsRatios) {
    state.impulseTracking = "on";
    state.knowsRatios = true;
  } else {
    state.impulseTracking = "learning";
    state.knowsRatios = false;
    state.learningStartMonth = localMonthKey(new Date());
  }
  persist();
  $("#onboarding").hidden = true;
  $("#appShell").hidden = false;
  resetEntryForm();
  renderAll();
  setView("homeView");
  if (state.impulseTracking === "learning") showToast(tr("learningNotice"));
  refreshOcrHealth();
}

function bindEvents() {
  $$(".tab").forEach(tab => {
    tab.addEventListener("click", () => setView(tab.dataset.view));
  });
  $$("[data-open-view]").forEach(button => {
    button.addEventListener("click", () => setView(button.dataset.openView));
  });
  $$("[data-language]").forEach(button => {
    if (button.closest("#languageSettings")) return;
    button.addEventListener("click", () => {
      state.language = button.dataset.language;
      persist();
      translateShell();
      $("#languageStep").hidden = true;
      $("#setupStep").hidden = false;
      prepareSetupStep();
    });
  });
  $$("#languageSettings [data-language]").forEach(button => {
    button.addEventListener("click", () => {
      state.language = button.dataset.language;
      persist();
      renderAll();
    });
  });
  $("#impulseSettings").addEventListener("click", event => {
    const button = event.target.closest("[data-impulse]");
    if (!button) return;
    const enable = button.dataset.impulse === "on";
    if (enable) {
      state.impulseTracking = state.learnedRatios || state.knowsRatios ? "on" : "learning";
      if (state.impulseTracking === "learning" && !state.learningStartMonth) {
        state.learningStartMonth = localMonthKey(new Date());
      }
    } else {
      state.impulseTracking = "off";
    }
    persist();
    renderAll();
    showToast(enable ? tr("impulseOn") : tr("impulseOff"));
  });
  $("#setupStep").addEventListener("submit", event => {
    event.preventDefault();
    completeOnboarding(true);
  });
  $("#skipSetup").addEventListener("click", () => completeOnboarding(false));
  $("#setupSavingsChoice").addEventListener("click", event => {
    const button = event.target.closest("[data-setup-savings]");
    if (!button) return;
    savingsHasGoal = button.dataset.setupSavings === "yes";
    $$("#setupSavingsChoice button").forEach(item =>
      item.classList.toggle("active", item === button)
    );
    $("#setupSavingsGoalField").hidden = !savingsHasGoal;
  });
  $("#setupImpulseChoice").addEventListener("click", event => {
    const button = event.target.closest("[data-setup-impulse]");
    if (!button) return;
    trackImpulse = button.dataset.setupImpulse === "yes";
    $$("#setupImpulseChoice button").forEach(item =>
      item.classList.toggle("active", item === button)
    );
    $("#setupRatiosField").hidden = !trackImpulse;
  });
  $("#setupRatiosChoice").addEventListener("click", event => {
    const button = event.target.closest("[data-setup-ratios]");
    if (!button) return;
    knowsRatios = button.dataset.setupRatios === "yes";
    $$("#setupRatiosChoice button").forEach(item =>
      item.classList.toggle("active", item === button)
    );
  });
  $("#savingsForm").addEventListener("submit", event => {
    event.preventDefault();
    state = setSavingsGoal(state, {
      goal: $("#settingsSavingsGoal").value,
      target: $("#settingsSavingsTarget").value,
      saved: $("#settingsSavingsSaved").value
    });
    persist();
    renderAll();
    showToast(tr("saveSavings"));
  });
  $("#depositSourceChoice").addEventListener("click", event => {
    const button = event.target.closest("[data-deposit-source]");
    if (!button) return;
    $$("#depositSourceChoice button").forEach(item =>
      item.classList.toggle("active", item === button)
    );
  });
  $("#depositForm").addEventListener("submit", event => {
    event.preventDefault();
    const amount = Number($("#depositAmount").value);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast(tr("enterAmount"));
      return;
    }
    const savings = state.savings || { goal: "", target: 0, saved: 0 };
    const fromBudget = $("#depositSourceChoice .active")?.dataset.depositSource === "yes";
    state = setSavingsGoal(state, {
      goal: savings.goal,
      target: savings.target,
      saved: Number(savings.saved) + amount
    });
    if (fromBudget) adjustMonthBudget(state.selectedMonth, -amount);
    persist();
    $("#depositAmount").value = "";
    renderAll();
    showToast(tr("depositDone"));
  });
  $("#withdrawButton").addEventListener("click", () => {
    const amount = Number($("#withdrawAmount").value);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast(tr("enterAmount"));
      return;
    }
    const savings = state.savings || { goal: "", target: 0, saved: 0 };
    if (amount > Number(savings.saved)) {
      showToast(tr("withdrawTooMuch"));
      return;
    }
    state = setSavingsGoal(state, {
      goal: savings.goal,
      target: savings.target,
      saved: Number(savings.saved) - amount
    });
    adjustMonthBudget(state.selectedMonth, amount);
    persist();
    $("#withdrawAmount").value = "";
    renderAll();
    showToast(tr("withdrawDone"));
  });

  $("#previousMonth").addEventListener("click", () => {
    state.selectedMonth = shiftMonth(state.selectedMonth, -1);
    persist();
    renderAll();
  });
  $("#nextMonth").addEventListener("click", () => {
    state.selectedMonth = shiftMonth(state.selectedMonth, 1);
    persist();
    renderAll();
  });
  $("#monthPicker").addEventListener("change", event => {
    if (!event.target.value) return;
    state.selectedMonth = event.target.value;
    persist();
    renderAll();
  });

  $("#previousTrendMonth").addEventListener("click", () => {
    state.selectedMonth = shiftMonth(state.selectedMonth, -1);
    persist();
    renderAll();
  });
  $("#nextTrendMonth").addEventListener("click", () => {
    state.selectedMonth = shiftMonth(state.selectedMonth, 1);
    persist();
    renderAll();
  });
  $("#trendMonthPicker").addEventListener("change", event => {
    if (!event.target.value) return;
    state.selectedMonth = event.target.value;
    persist();
    renderAll();
  });

  $("#entryForm").addEventListener("submit", handleEntrySubmit);
  $("#cancelEdit").addEventListener("click", () => {
    editingTransactionId = null;
    resetEntryForm();
    setView("homeView");
  });
  $("#recentList").addEventListener("click", event => {
    const editButton = event.target.closest("[data-edit-id]");
    const deleteButton = event.target.closest("[data-delete-id]");
    const cancelImpulseButton = event.target.closest("[data-cancel-impulse]");
    if (editButton) editTransaction(editButton.dataset.editId);
    if (cancelImpulseButton) {
      state = markImpulse(state, cancelImpulseButton.dataset.cancelImpulse, false);
      persist();
      renderAll();
      showToast(tr("impulseCancelled"));
    }
    if (deleteButton) {
      if (!window.confirm(tr("confirmDelete"))) return;
      state = deleteTransaction(state, deleteButton.dataset.deleteId);
      persist();
      renderAll();
      showToast(tr("transactionDeleted"));
    }
  });

  $("#periodSelector").addEventListener("click", event => {
    const button = event.target.closest("[data-period]");
    if (!button) return;
    currentPeriod = button.dataset.period;
    $$("#periodSelector button").forEach(item => item.classList.toggle("active", item === button));
    renderTrends();
  });

  $("#galleryInput").addEventListener("change", handleImageSelection);
  $("#cameraInput").addEventListener("change", handleImageSelection);
  $("#recognizeButton").addEventListener("click", recognizeSelectedImages);
  $("#retryOcrHealth").addEventListener("click", refreshOcrHealth);
  ["#ocrCandidates", "#billCandidates"].forEach(selector => {
    $(selector).addEventListener("input", updateCandidate);
    $(selector).addEventListener("change", updateCandidate);
  });
  $("#importOcrButton").addEventListener("click", () => importCandidates("ocr"));
  $("#importBillButton").addEventListener("click", () => importCandidates("bill"));
  $("#billInput").addEventListener("change", handleBillFile);

  $("#budgetForm").addEventListener("submit", handleBudgetSubmit);
  $("#budgetRatioInputs").addEventListener("input", updateBudgetRatioTotal);
  $("#saveOcrToken").addEventListener("click", () => {
    state.ocrToken = $("#ocrTokenInput").value.trim();
    persist();
    refreshOcrHealth();
    showToast(tr("settingsSaved"));
  });
  $("#saveExchangeRate").addEventListener("click", () => {
    const foreignCurrency = state.baseCurrency === "HKD" ? "CNY" : "HKD";
    const key = `${foreignCurrency}-${state.baseCurrency}`;
    state.exchangeRates ||= {};
    const rate = Number($("#exchangeRateInput").value);
    if (Number.isFinite(rate) && rate > 0) {
      state.exchangeRates[key] = rate;
    } else {
      delete state.exchangeRates[key];
    }
    persist();
    showToast(tr("settingsSaved"));
  });
  $("#addCategoryButton").addEventListener("click", () => {
    try {
      state = addCustomCategory(state, $("#newCategoryName").value);
      persist();
      $("#newCategoryName").value = "";
      renderAll();
    } catch (error) {
      showToast(error.message || tr("categoryRequired"));
    }
  });
  $("#categoryManageList").addEventListener("click", event => {
    const renameButton = event.target.closest("[data-rename-category]");
    if (renameButton) {
      const id = renameButton.dataset.renameCategory;
      const category = state.categories.find(item => item.id === id);
      const value = $(`[data-category-name="${CSS.escape(id)}"]`).value.trim();
      if (category && value) {
        state = language() === "en"
          ? renameCategory(state, id, category.nameZh, value)
          : renameCategory(state, id, value, category.nameEn);
        persist();
        renderAll();
        showToast(tr("settingsSaved"));
      }
      return;
    }
    const button = event.target.closest("[data-archive-category]");
    if (!button) return;
    if (!window.confirm(tr("confirmDeleteCategory"))) return;
    state = archiveCategory(state, button.dataset.archiveCategory);
    persist();
    renderAll();
    showToast(tr("settingsSaved"));
  });
  $("#addChannelButton").addEventListener("click", () => {
    const name = $("#newChannelName").value.trim();
    if (!name) return;
    state = addCustomChannel(state, name, name, $("#newChannelType").value);
    persist();
    $("#newChannelName").value = "";
    renderAll();
  });
  $("#channelManageList").addEventListener("click", event => {
    const button = event.target.closest("[data-rename-channel]");
    if (!button) return;
    const id = button.dataset.renameChannel;
    const channel = state.channels.find(item => item.id === id);
    const value = $(`[data-channel-name="${CSS.escape(id)}"]`).value.trim();
    if (!channel || !value) return;
    state = language() === "en"
      ? renameChannel(state, id, channel.nameZh, value, channel.type)
      : renameChannel(state, id, value, channel.nameEn, channel.type);
    persist();
    renderAll();
    showToast(tr("settingsSaved"));
  });
  $("#exportBackup").addEventListener("click", exportBackup);
  $("#restoreInput").addEventListener("change", restoreBackup);
  $("#restartOnboarding").addEventListener("click", () => {
    if (!window.confirm(tr("restartConfirm"))) return;
    state.onboardingComplete = false;
    persist();
    location.reload();
  });
  $("#clearData").addEventListener("click", () => {
    if (!window.confirm(tr("clearConfirm"))) return;
    state.transactions = [];
    persist();
    renderAll();
    showToast(tr("cleared"));
  });
  $("#dismissBudgetAlert").addEventListener("click", () => {
    $("#budgetAlert").hidden = true;
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") $("#budgetAlert").hidden = true;
  });
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  if (["https:", "http:"].includes(location.protocol)) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController && !refreshing) {
        refreshing = true;
        window.location.reload();
      }
    });
    navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" })
      .then(registration => registration.update())
      .catch(() => {});
  }
}

function boot() {
  state.selectedMonth ||= localMonthKey(new Date());
  const rollover = applyMonthRollover(state, new Date());
  if (rollover.changed) {
    state = rollover.state;
    persist();
  }
  completeImpulseLearning();
  translateShell();
  bindEvents();
  resetEntryForm();
  renderAll();

  if (state.language) {
    if (state.onboardingComplete) {
      $("#onboarding").hidden = true;
      $("#appShell").hidden = false;
      refreshOcrHealth();
    } else {
      $("#languageStep").hidden = true;
      $("#setupStep").hidden = false;
      prepareSetupStep();
    }
  }
  if (state.onboardingComplete) setView("homeView");
  if (rollover.changed && rollover.leftover > 0) {
    showToast(tr("rolloverSaved", { amount: withCurrency(rollover.leftover) }));
  }
  registerServiceWorker();
}

boot();
