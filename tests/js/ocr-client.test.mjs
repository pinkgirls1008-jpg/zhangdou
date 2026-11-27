import test from "node:test";
import assert from "node:assert/strict";

import {
  checkOcrHealth,
  errorMessageKey,
  recognizeImage
} from "../../js/ocr.js";

test("health check reports unavailable when the endpoint fails", async () => {
  const health = await checkOcrHealth(async () => {
    throw new Error("offline");
  });

  assert.equal(health.status, "unavailable");
});

test("recognizes an image with the access token", async () => {
  let captured;
  const fetchImpl = async (url, options) => {
    captured = { url, options };
    return new Response(
      JSON.stringify({
        ok: true,
        text: "付款成功",
        lines: [{ text: "付款成功", confidence: 0.99, box: null }],
        provider: "mock",
        durationMs: 12
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };
  const file = new File([new Uint8Array([1, 2, 3])], "receipt.png", { type: "image/png" });

  const result = await recognizeImage(file, "token", fetchImpl);

  assert.equal(result.text, "付款成功");
  assert.equal(captured.options.headers["X-Zhangdou-Token"], "token");
  assert.ok(captured.options.body instanceof FormData);
});

test("retries one server failure then succeeds", async () => {
  let attempts = 0;
  const fetchImpl = async () => {
    attempts += 1;
    if (attempts === 1) {
      return new Response(
        JSON.stringify({ ok: false, error: { code: "OCR_UPSTREAM_ERROR", message: "busy" } }),
        { status: 502, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({ ok: true, text: "ok", lines: [], provider: "mock", durationMs: 5 }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };
  const file = new File([new Uint8Array([1])], "receipt.png", { type: "image/png" });

  const result = await recognizeImage(file, "", fetchImpl, { retryDelayMs: 0 });

  assert.equal(result.text, "ok");
  assert.equal(attempts, 2);
});

test("does not retry authentication failure", async () => {
  let attempts = 0;
  const fetchImpl = async () => {
    attempts += 1;
    return new Response(
      JSON.stringify({ ok: false, error: { code: "ACCESS_TOKEN_INVALID", message: "bad token" } }),
      { status: 401, headers: { "Content-Type": "application/json" } }
    );
  };
  const file = new File([new Uint8Array([1])], "receipt.png", { type: "image/png" });

  await assert.rejects(() => recognizeImage(file, "", fetchImpl), /bad token|access/i);
  assert.equal(attempts, 1);
});

test("maps known service errors to translation keys", () => {
  assert.equal(errorMessageKey("OCR_UPSTREAM_TIMEOUT"), "timeoutError");
  assert.equal(errorMessageKey("OCR_UNAVAILABLE"), "serviceUnavailable");
  assert.equal(errorMessageKey("OCR_RATE_LIMITED"), "serviceUnavailable");
  assert.equal(errorMessageKey("UNKNOWN"), "serverError");
});
