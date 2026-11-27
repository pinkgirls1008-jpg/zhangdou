import test from "node:test";
import assert from "node:assert/strict";

import { I18N, t } from "../../js/i18n.js";

test("Chinese and English dictionaries have identical keys", () => {
  assert.deepEqual(Object.keys(I18N.zh).sort(), Object.keys(I18N.en).sort());
});

test("translations interpolate without leaving placeholders", () => {
  assert.equal(
    t("zh", "savedMessage", { category: "饮食" }),
    "已记入饮食"
  );
  assert.equal(
    t("en", "savedMessage", { category: "Food" }),
    "Saved to Food"
  );
});

test("missing key is visible in development rather than silently blank", () => {
  assert.equal(t("en", "missingTranslationKey"), "[missingTranslationKey]");
});
