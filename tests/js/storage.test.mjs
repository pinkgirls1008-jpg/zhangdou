import test from "node:test";
import assert from "node:assert/strict";

import {
  createBackup,
  loadState,
  parseBackup,
  saveState
} from "../../js/storage.js";

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key)
  };
}

test("migrates legacy data when no Zhangdou state exists", () => {
  const storage = memoryStorage({
    "liangru.transactions.v1": JSON.stringify([
      { id: "legacy", amount: 22, category: "food", occurredAt: "2026-11-18T10:00:00Z" }
    ])
  });

  const state = loadState(storage, new Date("2026-11-19T00:00:00Z"));

  assert.equal(state.transactions[0].amount, 22);
  assert.equal(state.transactions[0].categoryId, "food");
});

test("saves only the current versioned state", () => {
  const storage = memoryStorage();
  const state = {
    version: 1,
    language: "zh",
    transactions: [],
    categories: [],
    channels: [],
    budgets: {}
  };

  saveState(storage, state);

  assert.equal(JSON.parse(storage.getItem("zhangdou.state.v1")).language, "zh");
});

test("rejects a malformed or incompatible backup", () => {
  assert.throws(() => parseBackup("{oops"), /invalid backup/i);
  assert.throws(
    () => parseBackup(JSON.stringify({ app: "other", version: 1, state: {} })),
    /invalid backup/i
  );
});

test("backup redacts the OCR invite code", () => {
  const backup = createBackup({
    version: 1,
    language: "zh",
    ocrToken: "secret-invite-code",
    transactions: []
  });

  assert.equal(backup.state.ocrToken, undefined);
  assert.equal(backup.state.language, "zh");
});
