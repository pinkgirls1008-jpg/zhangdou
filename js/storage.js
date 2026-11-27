import { migrateLegacyState, normalizeState } from "./model.js";

export const STORAGE_KEY = "zhangdou.state.v1";
export const LEGACY_TRANSACTION_KEY = "liangru.transactions.v1";
export const LEGACY_SETTINGS_KEY = "liangru.settings.v1";
export const BACKUP_APP = "zhangdou";

export function loadState(storage = globalThis.localStorage, now = new Date()) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      return normalizeState(JSON.parse(raw), now);
    } catch {
      // A corrupt local state falls through to legacy migration.
    }
  }
  const legacyTransactions = storage.getItem(LEGACY_TRANSACTION_KEY);
  const legacySettings = storage.getItem(LEGACY_SETTINGS_KEY);
  if (legacyTransactions || legacySettings) {
    return migrateLegacyState(legacyTransactions, legacySettings, now);
  }
  return normalizeState(null, now);
}

export function saveState(storage = globalThis.localStorage, state) {
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function createBackup(state) {
  const redacted = structuredClone(state);
  delete redacted.ocrToken;
  return {
    app: BACKUP_APP,
    version: 1,
    exportedAt: new Date().toISOString(),
    state: redacted
  };
}

export function parseBackup(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error("Invalid backup file.");
  }
  if (
    !payload ||
    payload.app !== BACKUP_APP ||
    payload.version !== 1 ||
    !payload.state ||
    typeof payload.state !== "object"
  ) {
    throw new Error("Invalid backup file.");
  }
  return normalizeState(payload.state);
}
