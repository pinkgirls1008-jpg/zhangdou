export class OcrRequestError extends Error {
  constructor(code, message, status = 0, retryable = false) {
    super(message || code);
    this.name = "OcrRequestError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

const ERROR_KEYS = {
  OCR_UPSTREAM_TIMEOUT: "timeoutError",
  OCR_TIMEOUT: "timeoutError",
  OCR_UNAVAILABLE: "serviceUnavailable",
  OCR_NOT_CONFIGURED: "serviceUnavailable",
  OCR_QUOTA_EXCEEDED: "serviceUnavailable",
  OCR_RATE_LIMITED: "serviceUnavailable",
  OCR_DAILY_LIMIT: "serviceUnavailable",
  ACCESS_TOKEN_INVALID: "serviceUnavailable",
  NETWORK_ERROR: "networkError"
};

export function errorMessageKey(code) {
  return ERROR_KEYS[code] || "serverError";
}

async function responsePayload(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

export async function checkOcrHealth(fetchImpl = globalThis.fetch) {
  try {
    const response = await fetchImpl("/api/health", {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store"
    });
    const payload = await responsePayload(response);
    if (response.ok && ["ready", "configured"].includes(payload.status)) return payload;
    return {
      ok: false,
      status: "unavailable",
      provider: payload.provider || "",
      error: payload.error || { code: "OCR_UNAVAILABLE" }
    };
  } catch {
    return {
      ok: false,
      status: "unavailable",
      provider: "",
      error: { code: "NETWORK_ERROR" }
    };
  }
}

async function recognizeOnce(file, token, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const body = new FormData();
  body.append("image", file, file.name || "receipt.png");
  const headers = { Accept: "application/json" };
  if (token) headers["X-Zhangdou-Token"] = token;
  try {
    const response = await fetchImpl("/api/ocr", {
      method: "POST",
      body,
      headers,
      signal: controller.signal
    });
    const payload = await responsePayload(response);
    if (response.ok && payload.ok) return payload;
    const error = payload.error || {};
    throw new OcrRequestError(
      error.code || "OCR_SERVER_ERROR",
      error.message || "OCR failed.",
      response.status,
      Boolean(error.retryable) || response.status >= 500
    );
  } catch (error) {
    if (error instanceof OcrRequestError) throw error;
    if (error.name === "AbortError") {
      throw new OcrRequestError("OCR_TIMEOUT", "Recognition timed out.", 0, true);
    }
    throw new OcrRequestError("NETWORK_ERROR", "Network request failed.", 0, true);
  } finally {
    clearTimeout(timeout);
  }
}

function delay(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

export async function recognizeImage(
  file,
  token = "",
  fetchImpl = globalThis.fetch,
  options = {}
) {
  const timeoutMs = options.timeoutMs || 30000;
  const retryDelayMs = options.retryDelayMs ?? 650;
  try {
    return await recognizeOnce(file, token, fetchImpl, timeoutMs);
  } catch (error) {
    if (!(error instanceof OcrRequestError) || !error.retryable) throw error;
    await delay(retryDelayMs);
    return recognizeOnce(file, token, fetchImpl, timeoutMs);
  }
}
