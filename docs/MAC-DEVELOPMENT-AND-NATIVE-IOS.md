# 账豆 Mac 开发交接与原生 iOS OCR 方案

版本：0.4.3-beta  
交接日期：2026-11-20

## 1. 交接目标

小组成员需要在 Mac 上完成两项工作：

1. 继续维护现有 PWA 版本：Swift 原生版本尚未完成前，使用现有前端、Python API 和 RapidOCR 继续迭代与测试。
2. 开发面向大众发布的原生 iPhone App：使用 SwiftUI、PhotosPicker、VisionKit 和 Apple Vision，将 OCR 完全放在 iPhone 本地执行。

“绝对稳定”不能解释为任意模糊图片都 100% 准确。本方案可以消除服务端宕机、浏览器 WASM 启动失败和网络依赖，并让无法识别的图片始终进入人工修正流程。

## 2. 当前软件结构

```text
index.html / styles.css      现有 iPhone PWA 界面
js/model.js                  账本、类别、渠道、预算和迁移
js/analytics.js              冲动指数、预算建议、图表数据
js/i18n.js                   中英文文案
server/transaction_parser.py 小票、长截图和 CSV 解析
server/providers/            RapidOCR / Google Vision provider
server/app.py                静态页面和 OCR/账单 API
tests/js                     Node 单元测试
server/tests                 Python 单元测试
tests/e2e                    Playwright iPhone 尺寸测试
presentation                 演示账本和测试小票
```

## 3. 在 Mac 上继续开发现有 PWA

### 3.1 环境

- macOS 13 或更高版本
- Python 3.12
- 可选：Node.js 当前 LTS，用于运行前端测试
- iPhone 真机，用于 Safari 验收

### 3.2 安装与运行

```bash
cd 解压后的项目目录
bash setup-macos.command
bash start-local.command
```

脚本会：

- 创建 `.venv`
- 安装 macOS 兼容的 RapidOCR 和 ONNX Runtime
- 启动本地 Python 服务
- 打开 `http://127.0.0.1:8765/`
- 生成 `tmp/iphone/zhangdou-access-qr.png`

### 3.3 测试

```bash
source .venv/bin/activate
python -m unittest discover -s server/tests -v
```

如果安装了 Node.js：

```bash
node --test tests/js
node tests/e2e/test_smoke.py
```

端到端测试还需要先启动账豆服务。

## 4. 原生 iOS 方案

### 4.1 唯一推荐架构

```text
SwiftUI iPhone App
├── PhotosPicker：选择已有截图
├── VisionKit 文稿相机：拍摄纸质小票
├── Apple Vision OCR：设备本地文字识别
├── ReceiptParser：金额、时间、商户和方向解析
├── Review UI：逐笔修改与勾选
├── SwiftData：本地账本、预算、类别和设置
└── Swift Charts：消费和冲动指数图表
```

不建议把现有 PWA 原样嵌入 WKWebView。WebView 可以展示页面，但本地截图、相机、Vision 和 App Store 权限仍需要原生 Swift 桥接，复杂度和不稳定点都比直接使用 SwiftUI 更高。

### 4.2 识图入口

1. 相册选择使用 `PhotosUI.PhotosPicker`，不要把 `capture` 属性带入相册入口。
2. 单据拍摄使用 `VisionKit.VNDocumentCameraViewController`，获得已纠正透视的多页图片。
3. 允许一次选择多张截图，并对每张图片独立返回候选交易。
4. 每笔候选交易都要经过核对页面，不能自动静默入账。

### 4.3 Apple Vision OCR

推荐使用 `VNRecognizeTextRequest`：

```swift
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = true
request.recognitionLanguages = request.supportedRecognitionLanguages(
    for: .accurate,
    revision: VNRecognizeTextRequestRevision3
).filter {
    ["zh-Hans", "zh-Hant", "zh-Hant-HK", "en-US"].contains($0)
}

let handler = VNImageRequestHandler(cgImage: cgImage, orientation: orientation)
try handler.perform([request])
```

实现要求：

- 先纠正照片 EXIF 方向。
- 长边超过 3000 px 时缩放，避免内存峰值。
- 使用 `.accurate`；普通快速模式只用于低清预览。
- 按观测框从上到下、从左到右排序文字。
- 保存 OCR 置信度和原始识别段落，用于“查看原文”。
- 不在本地识别失败时自动上传图片；云端备用必须由用户明确同意。

### 4.4 多笔截图解析

将 `server/transaction_parser.py` 的逻辑移植到 Swift：

- 使用日期行作为交易锚点。
- 支持 `YYYY-MM-DD HH:mm`、`DD.MM.YYYY`、`MM月DD日 HH:mm`、今天/昨天/前天。
- 支持商户、金额、日期分行或同行。
- 每笔交易独占一个候选卡片，可单选或批量导入。
- 英文小票优先使用 `Total`、`Grand Total`、`Amount Due`、`Balance Due`。
- 忽略 `Ref`、`Txn`、`OTNo`、订单号、日期中的数字。
- 要移植现有 Python 回归样例，尤其是用户提供的 LOG-ON 小票：必须解析为 `HKD 268.0`，不能取 `72414`。

### 4.5 CSV 收支方向

Swift CSV 解析必须保留以下规则：

- 支持 `收/支`、`收支类型`、`交易方向`、`资金方向`。
- 支持独立的“收入金额/支出金额”列。
- 只导入明确为支出的记录。
- 跳过收入、退款、不计收支、中性交易和方向未知记录。
- 扫描完整文件定位表头，不能只看前 10 行。
- CSV 表头无法识别时不得退回“所有数字都是支出”的通用文本解析。

### 4.6 本地数据模型

建议使用 SwiftData：

- `Transaction`
- `Category`
- `SpendingChannel`
- `MonthlyBudget`
- `ExchangeRate`
- `OcrCandidate`
- `ImportBatch`

所有金额统一保存为 `Decimal`，不要使用浮点数承担账务计算。交易保存：

- 基础统计金额
- 原币金额和币种
- 手动换算率
- 来源、OCR 原文和置信度
- 创建/修改时间

### 4.7 本地 OCR 稳定性验证

每轮发布前必须在真实 iPhone 上执行：

1. 飞行模式下选择相册图片并识别。
2. 飞行模式下拍照识别。
3. 连续识别 30 张截图，无进程崩溃或明显内存增长。
4. 分别测试微信、支付宝、八达通、英文收据和长截图。
5. 至少用 100 张真实匿名样本统计金额、日期、商户正确率。
6. OCR 失败时仍有手动补录路径。

## 5. 原生开发阶段

### 阶段 A：OCR 技术验证

- 创建 SwiftUI 工程，最低建议 iOS 17。
- 完成 PhotosPicker、文稿相机和 Vision OCR 的单页 Demo。
- 使用 20 张真实小票验证语言列表、准确率和内存。
- 将 LOG-ON 小票加入 XCTest fixture。

验收：飞行模式下从相册选择图片并得到文字，不依赖任何服务器。

### 阶段 B：解析器迁移

- 移植英文小票、中文支付截图、长截图和 CSV 解析测试。
- 建立 `ReceiptParserTests.swift`。
- 与现有 Python fixture 做逐项结果对照。

验收：现有 61 项后端测试中的解析核心均有 Swift 对应测试。

### 阶段 C：账本与 UI

- 使用 SwiftData 重做账本、类别、渠道、预算与编辑。
- 用 Swift Charts 实现日/周/月/年与冲动消费图表。
- 使用 String Catalog 实现中英文。
- 导入现有 JSON 备份，保证迁移路径。

### 阶段 D：分发

- 注册 Apple Developer Program。
- 配置 Bundle ID、签名和 TestFlight。
- 邀请小范围用户通过 TestFlight 试用。
- 加入隐私政策、支持页面和 App Store 隐私说明。
- 通过 App Store Review 后公开分发。

## 6. App Store 前必须补齐

- 隐私政策与数据删除说明
- 相机和相册权限用途文案
- 如果引入云 OCR，单独的第三方数据处理说明
- 不宣称冲动指数是心理诊断或金融建议
- App 图标、启动画面和无障碍标签
- 崩溃、性能和 OCR 失败监控
- iOS 最低版本和语言支持清单

## 7. Windows 无法替代的验证

以下项目必须由 Mac 和真实 iPhone 完成：

- Xcode 编译与签名
- Vision OCR 在当前 iOS 版本上的语言支持
- 相册和相机权限体验
- 真机内存、发热与连续识别
- TestFlight 和 App Store 审核

现有 Windows 环境已验证：Python 依赖存在 macOS 13+ Apple Silicon/Intel 安装包、PWA 功能测试通过，但无法替代上述真机验收。

