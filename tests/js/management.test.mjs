import test from "node:test";
import assert from "node:assert/strict";

import {
  addCustomChannel,
  createDefaultState,
  renameCategory,
  renameChannel
} from "../../js/model.js";

const NOW = new Date("2026-11-19T04:00:00.000Z");

test("renames a category while preserving historical snapshots", () => {
  const state = createDefaultState(NOW);
  const renamed = renameCategory(state, "food", "餐饮", "Dining");

  assert.equal(renamed.categories.find(item => item.id === "food").nameZh, "餐饮");
  assert.equal(renamed.categories.find(item => item.id === "food").nameEn, "Dining");
});

test("adds and renames a custom spending channel", () => {
  const state = createDefaultState(NOW);
  const added = addCustomChannel(state, "校园卡", "Campus card", "offline");
  const channel = added.channels.at(-1);
  const renamed = renameChannel(added, channel.id, "学生卡", "Student card");
  const updated = renamed.channels.find(item => item.id === channel.id);

  assert.equal(updated.nameZh, "学生卡");
  assert.equal(updated.nameEn, "Student card");
  assert.equal(updated.type, "offline");
});
