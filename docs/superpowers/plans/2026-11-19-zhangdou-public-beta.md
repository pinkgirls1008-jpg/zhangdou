# 账豆公测版 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建可安装到 iPhone 主屏幕、可离线管理账本并通过云端 OCR 识别消费截图的账豆公测版。

**Architecture:** 前端使用原生 ES modules 的 PWA，账本保存在 iPhone 本地。Python 网关提供静态页面、健康检查、图片识别和账单提取 API，并通过统一 provider 接口连接本地测试 OCR 或托管 OCR。所有识别结果先进入核对页，再由用户确认入账。

**Tech Stack:** HTML/CSS/JavaScript ES modules, SVG charts, Python 3.12, Flask, Pillow, RapidOCR/ONNX Runtime, Google Cloud Vision REST API, `node:test`, Python `unittest`.

**Spec:** `docs/specs/2026-11-19-zhangdou-design.md`

## Global Constraints

- 产品名必须为“账豆 / Zhangdou”。
- 中英文所有用户可见文案必须来自翻译字典。
- 消费默认类别为饮食、买衣服、住宿、通勤、日用品。
- 消费渠道必须区分网购和线下，并支持用户新增与修改。
- 类别支持列表选择和自由输入；用户创建的类别可编辑。
- 预算颜色：`<25%` 紫、`25%–<50%` 黄、`50%–100%` 绿、`>100%` 黑。
- 类别或总预算达到 50% 时，每个周期只弹窗提醒一次。
- OCR 图片默认不上传第三方；云端识别只发送到账豆网关。
- OCR 选择、核对、编辑、勾选和入账必须是同一条用户流程。
- 旧版 `liangru.*` 数据必须自动迁移。
- 目标视口为 iPhone Safari；页面不得横向溢出。
- 所有新增文本文件使用 UTF-8。
- 服务端密钥不得进入前端或版本库。

## Review Focus

- 上传空文件、伪造图片、超大图片或受密码保护 PDF 时，接口返回可理解的 4xx，而不是崩溃。
- 云端 OCR 超时、额度耗尽或未配置时，前端显示明确状态并允许重试或手动录入。
- 日期跨月、夜间、本地时区与夏令时式边界不会把记录放进错误月份或误判消费时间。
- 用户删除或改名自定义类别后，历史账本仍能显示与统计原记录。
- 首次迁移破坏旧数据或重复导入时，用户仍有可恢复的备份。

---

### Task 1: OCR 网关与 Provider 接口

**Files:**
- Create: `server/requirements.txt`
- Create: `server/app.py`
- Create: `server/ocr_service.py`
- Create: `server/providers/__init__.py`
- Create: `server/providers/base.py`
- Create: `server/providers/google_vision.py`
- Create: `server/providers/rapidocr_local.py`
- Create: `server/tests/test_ocr_api.py`
- Create: `server/tests/test_providers.py`

**Interfaces:**
- Produces: `create_app(config: dict | None = None) -> Flask`
- Produces: `OcrProvider.recognize(image: bytes, content_type: str, languages: list[str]) -> OcrResult`
- Produces: `OcrResult(text: str, lines: list[OcrLine], provider: str, duration_ms: int)`
- Produces: `OcrLine(text: str, confidence: float, box: list[list[float]] | None)`
- API: `GET /api/health -> {"status":"ready"|"unavailable", "provider":"...", "version":"..."}`
- API: `POST /api/ocr` with multipart `image` returns `{"ok":true,"text":"...","lines":[...],"provider":"...","durationMs":123}`

- [ ] **Step 1: Write failing health and unavailable-OCR tests**

```python
def test_health_reports_unavailable_without_provider(self):
    response = self.client.get("/api/health")
    self.assertEqual(response.status_code, 200)
    self.assertEqual(response.json["status"], "unavailable")

def test_ocr_returns_structured_error_when_provider_missing(self):
    response = self.client.post("/api/ocr", data={})
    self.assertEqual(response.status_code, 503)
    self.assertEqual(response.json["error"]["code"], "OCR_UNAVAILABLE")
```

- [ ] **Step 2: Run only the new tests and verify failure**

Run: `python -m unittest server.tests.test_ocr_api -v`
Expected: FAIL because `server.app.create_app` does not exist.

- [ ] **Step 3: Implement Flask app factory, provider protocol, error envelope and config loading**

Use `OCR_PROVIDER=mock|rapidocr|google`, `GOOGLE_VISION_API_KEY`, `MAX_UPLOAD_MB`, and `OCR_ACCESS_TOKEN`. The mock provider is allowed only when `APP_ENV=test`.

- [ ] **Step 4: Implement Google Vision and local RapidOCR providers behind one interface**

Google uses `DOCUMENT_TEXT_DETECTION` with language hints `zh-Hans`, `zh-Hant-HK`, and `en`. RapidOCR is imported lazily so the cloud deployment does not load local OCR dependencies.

- [ ] **Step 5: Add provider success, timeout, malformed response and provider-factory tests**

Run: `python -m unittest server.tests.test_providers server.tests.test_ocr_api -v`
Expected: all tests PASS.

- [ ] **Step 6: Checkpoint**

Record the changed files in the implementation log; no Git executable is available in this workspace.

---

### Task 2: OCR 解析与账单文件提取

**Files:**
- Create: `server/transaction_parser.py`
- Create: `server/bill_extractor.py`
- Create: `server/tests/test_transaction_parser.py`
- Create: `server/tests/test_bill_extractor.py`
- Modify: `server/app.py`

**Interfaces:**
- Produces: `parse_transactions(text: str, now: datetime, default_source: str) -> list[ParsedTransaction]`
- Produces: `ParsedTransaction(amount: float, occurred_at: datetime, merchant: str, category_hint: str, source: str, source_app: str, confidence: float, raw_text: str)`
- Produces: `extract_bill_bytes(filename: str, content: bytes) -> str`
- API: `POST /api/bill/extract` accepts `csv`, `txt`, or `pdf` and returns raw text plus parsed candidates.

- [ ] **Step 1: Add failing parser tests for receipts and payment screenshots**

```python
def test_parses_hkd_payment_with_hong_kong_date():
    rows = parse_transactions("付款成功\nHK$36.80\n2026年11月18日 21:18\n谭仔米线", NOW, "screenshot")
    self.assertEqual(rows[0].amount, 36.80)
    self.assertEqual(rows[0].merchant, "谭仔米线")
    self.assertEqual(rows[0].source_app, "wechat")

def test_does_not_treat_bank_balance_as_expense():
    rows = parse_transactions("余额 HK$2,000.00\n消费 HK$48.00\n2026-11-19 12:30", NOW, "screenshot")
    self.assertEqual([row.amount for row in rows], [48.00])
```

- [ ] **Step 2: Run parser tests and verify failure**

Run: `python -m unittest server.tests.test_transaction_parser -v`
Expected: FAIL with missing import.

- [ ] **Step 3: Implement amount, date, merchant, source-app and category parsing**

Prioritize explicit expense labels, strip currency separators, parse Chinese and ISO dates, and fall back to `now` only when OCR contains an amount but no valid date.

- [ ] **Step 4: Add failing CSV/TXT variant tests for WeChat, Alipay and Octopus**

Test comma CSV, tab-separated TXT, BOM-prefixed UTF-8, income rows that must be skipped, and duplicate transaction IDs.

- [ ] **Step 5: Implement encoding detection, CSV/TXT decoding and PDF text extraction**

Use `charset-normalizer` for encoding detection and `PyMuPDF` for text PDFs. Reject encrypted and unreadable PDFs with structured errors.

- [ ] **Step 6: Run parser and bill tests**

Run: `python -m unittest server.tests.test_transaction_parser server.tests.test_bill_extractor -v`
Expected: all tests PASS.

---

### Task 3: 前端数据模型、迁移、预算与冲动分析

**Files:**
- Create: `js/model.js`
- Create: `js/analytics.js`
- Create: `js/parsers.js`
- Create: `tests/js/model.test.mjs`
- Create: `tests/js/analytics.test.mjs`
- Create: `package.json`

**Interfaces:**
- Produces: `createDefaultState(now: Date) -> AppState`
- Produces: `migrateLegacyState(rawTransactions: string, rawSettings: string, now: Date) -> AppState`
- Produces: `budgetStatus(spent: number, budget: number) -> {ratio:number,color:"purple"|"yellow"|"green"|"black"}`
- Produces: `calculateImpulse(transactions: Transaction[], now: Date) -> ImpulseSummary`
- Produces: `buildBudgetSuggestion(state: AppState, month: string) -> BudgetSuggestion`
- Produces: `buildChartData(transactions: Transaction[], period: "day"|"week"|"month"|"year", anchor: Date) -> ChartData`

- [ ] **Step 1: Add failing model tests for defaults, custom category preservation and legacy migration**

```js
test("migrates legacy category keys and preserves every amount", () => {
  const state = migrateLegacyState(
    JSON.stringify([{id:"1", amount:36.8, category:"food", occurredAt:"2026-11-18T13:18:00Z"}]),
    "{}",
    new Date("2026-11-19T00:00:00Z")
  );
  assert.equal(state.transactions[0].categoryId, "food");
  assert.equal(state.transactions[0].amount, 36.8);
  assert.equal(state.transactions[0].channelId, "offline");
});
```

- [ ] **Step 2: Run model tests and verify failure**

Run: `node --test tests/js/model.test.mjs`
Expected: FAIL because `js/model.js` does not exist.

- [ ] **Step 3: Implement data schema, default categories/channels, migrations and validation**

Use versioned storage keys `zhangdou.state.v1`; migrate `liangru.transactions.v1` and `liangru.settings.v1` exactly once.

- [ ] **Step 4: Add failing budget and impulse tests with exact boundary values**

Test ratios `0.249`, `0.25`, `0.499`, `0.5`, `1.0`, `1.001`; test night, rapid repeat, unusual amount, impulse wording and monthly aggregation.

- [ ] **Step 5: Implement budget state, impulse scoring and Hong Kong seasonal advice**

Return reasons with every impulse contribution and explanations with every budget recommendation.

- [ ] **Step 6: Run JS unit tests**

Run: `node --test tests/js`
Expected: all tests PASS.

---

### Task 4: 中英界面、首次设置和总览

**Files:**
- Create: `js/i18n.js`
- Create: `js/app.js`
- Create: `index.html`
- Create: `styles.css`
- Create: `js/storage.js`
- Create: `tests/js/i18n.test.mjs`

**Interfaces:**
- Produces: `t(language, key, values?) -> string`
- Produces: `applyLanguage(root: Document, language: "zh"|"en") -> void`
- Produces: `renderApp(state: AppState) -> void`
- UI ids: `languageGate`, `homeView`, `trendView`, `entryView`, `importView`, `settingsView`.

- [ ] **Step 1: Add failing translation completeness test**

```js
test("Chinese and English dictionaries have identical keys", () => {
  assert.deepEqual(Object.keys(I18N.zh).sort(), Object.keys(I18N.en).sort());
});
```

- [ ] **Step 2: Implement language dictionary and onboarding**

The first launch asks for language and base currency, then offers an optional monthly budget.

- [ ] **Step 3: Build the iPhone-first app shell and bottom navigation**

Use safe-area insets, 44px minimum touch targets, and five views without horizontal overflow.

- [ ] **Step 4: Implement editable category budget cards and budget threshold alerts**

Alerts use persistent per-month alert state and appear only after successful expense saves.

- [ ] **Step 5: Add integration tests for language switching, budget colors and one-time alerts**

Run: `node --test tests/js`
Expected: all tests PASS.

---

### Task 5: 手动记账、编辑与类别/渠道管理

**Files:**
- Modify: `js/app.js`
- Modify: `js/model.js`
- Modify: `index.html`
- Modify: `styles.css`
- Create: `tests/js/transactions.test.mjs`

**Interfaces:**
- Produces: `addTransaction(state: AppState, draft: TransactionDraft) -> AppState`
- Produces: `updateTransaction(state: AppState, id: string, changes: Partial<Transaction>) -> AppState`
- Produces: `archiveCategory(state: AppState, id: string) -> AppState`
- Produces: `addCustomCategory(state: AppState, name: string, language: string) -> AppState`

- [ ] **Step 1: Add failing transaction mutation tests**

Test add, edit, delete, custom category creation, free-text category creation and category archival preserving history.

- [ ] **Step 2: Implement transaction mutation functions**

Amounts are stored in minor units or rounded to two decimals; `occurredAt` is stored as ISO UTC and rendered in local time.

- [ ] **Step 3: Build manual entry and edit sheets**

Category input supports a select/datalist and direct text. Channel allows `online`, `offline`, or a user-defined channel.

- [ ] **Step 4: Add category and channel settings management**

Default categories can be renamed but not deleted; custom categories can be archived.

- [ ] **Step 5: Run transaction tests and browser smoke test**

Run: `node --test tests/js/transactions.test.mjs`
Expected: all tests PASS; add/edit/delete smoke flow renders updated totals.

---

### Task 6: 识图上传、OCR 核对与账单导入

**Files:**
- Modify: `js/app.js`
- Modify: `js/parsers.js`
- Modify: `index.html`
- Modify: `styles.css`
- Create: `tests/js/ocr-client.test.mjs`

**Interfaces:**
- Produces: `checkOcrHealth(fetchImpl?) -> Promise<OcrHealth>`
- Produces: `recognizeImage(file: File, token?: string, fetchImpl?) -> Promise<OcrApiResult>`
- Produces: `renderOcrReview(candidates: ParsedTransaction[]) -> void`
- Produces: `confirmOcrTransactions() -> AppState`

- [ ] **Step 1: Add failing OCR client tests for ready, unavailable, timeout and malformed response**

Test user-facing error codes and one automatic retry only for network/5xx failures.

- [ ] **Step 2: Implement OCR client and visible service status**

The upload view shows checking, ready, or unavailable before the user chooses an image when possible.

- [ ] **Step 3: Build multi-image selection and crop/compress preview**

Accept images supported by iPhone Safari, reject oversized/invalid files and preserve the original filename for diagnosis.

- [ ] **Step 4: Build OCR candidate review cards**

Expose amount, date, merchant, category, channel, source app, raw text and confidence. All fields remain editable before import.

- [ ] **Step 5: Add CSV/TXT/PDF bill import flow and duplicate detection**

Show parsed count, duplicates skipped and any rejected rows before adding transactions.

- [ ] **Step 6: Run OCR client tests**

Run: `node --test tests/js/ocr-client.test.mjs`
Expected: all tests PASS.

---

### Task 7: 趋势、冲动分析与编辑历史

**Files:**
- Create: `js/charts.js`
- Modify: `js/app.js`
- Modify: `js/analytics.js`
- Modify: `index.html`
- Modify: `styles.css`
- Create: `tests/js/charts.test.mjs`

**Interfaces:**
- Produces: `renderPieChart(svg: SVGElement, slices: PieSlice[], options) -> void`
- Produces: `renderLineChart(svg: SVGElement, series: LineSeries[], options) -> void`
- Produces: `renderTrendView(state: AppState, period: Period, anchor: Date) -> void`

- [ ] **Step 1: Add failing chart-data tests**

Test empty data, zero totals, single category, many categories and period boundaries.

- [ ] **Step 2: Implement accessible SVG pie and line chart renderers**

Every slice has a label, amount and percentage; zero data renders a readable empty state rather than broken geometry.

- [ ] **Step 3: Build day/week/month/year selectors and spending charts**

Changing the period updates spending composition, trend line and amount totals.

- [ ] **Step 4: Add impulse trend, impulse-share pie and impulse-category pie**

Display the impulse score, count, frequency, total amount and share of overall spending.

- [ ] **Step 5: Run chart tests**

Run: `node --test tests/js/charts.test.mjs`
Expected: all tests PASS.

---

### Task 8: PWA、部署、数据与端到端验收

**Files:**
- Modify: `manifest.webmanifest`
- Modify: `sw.js`
- Create: `server/Dockerfile`
- Create: `server/.env.example`
- Create: `server/start-dev.ps1`
- Create: `server/serve-cloud.ps1`
- Create: `README.md`
- Create: `tests/e2e/test_smoke.py`

**Interfaces:**
- Produces: app response `GET / -> index.html`
- Produces: PWA shell cached without OCR WASM assets.
- Script: `server/start-dev.ps1 -Port 8765`

- [ ] **Step 1: Add failing service-worker and backend static-serving tests**

Verify `/`, `manifest.webmanifest`, JavaScript modules and icons are served; verify HTML is not cached after API responses.

- [ ] **Step 2: Implement production static serving and cache versioning**

Cache only app shell and icons. Never cache `/api/*`. Remove all Tesseract assets from cache lists.

- [ ] **Step 3: Implement backup, restore and clear-data flows with validation**

Restore requires a valid versioned backup and shows a preview count before replacing data.

- [ ] **Step 4: Add development and cloud deployment scripts**

Document local OCR, mock OCR and Google Vision environment settings. Fail fast if production starts without a provider or access token.

- [ ] **Step 5: Run the complete automated suite**

Run: `python -m unittest discover -s server/tests -v`
Run: `node --test tests/js`
Expected: all tests PASS.

- [ ] **Step 6: Perform iPhone-sized browser QA**

At 390×844 and 360×800, verify onboarding, manual entry, OCR unavailable state, OCR review, charts, budget colors, bilingual text and settings. Capture screenshots and fix overflow or unreachable controls.

- [ ] **Step 7: Verify the actual OCR path**

Recognize at least one Chinese/English receipt image through the configured provider. Record provider, duration, raw text and parsed fields. If no cloud key is available, verify the local RapidOCR adapter and mark cloud credentials as the only remaining deployment blocker.
