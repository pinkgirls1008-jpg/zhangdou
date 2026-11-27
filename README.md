# 账豆 Zhangdou

账豆是面向香港高校留学生的 iPhone 记账与预算应用。它支持手动记账、自定义类别和消费渠道、收据/微信/支付宝/八达通截图识别、CSV/TXT/PDF 账单导入、预算提醒、香港换季建议和冲动消费分析。

## 当前状态

这是邀请制公测版（`0.4.3-beta`），账本保存在用户 iPhone 的 Safari 本地存储中。识图由服务端 OCR 完成，浏览器不再启动旧版 Tesseract。`0.4.1` 修复了 iPhone 只能拍照、CSV 金额列误选和长截图只识别一笔的问题；`0.4.2` 修复微信账单收入和支出识别；`0.4.3` 加强英文小票金额优先级和日期/参考号过滤，并严格要求 CSV 仅有明确支出记录才能计入支出。

已实现：

- 中英文首次选择和设置内切换
- 五类默认消费、自由输入类别、自定义类别归档
- 网购/线下及自定义消费方式
- 手动新增、编辑和删除消费
- 月度总预算、类别比例和直接金额换算
- 紫色、黄色、绿色、黑色预算状态
- 总预算和类别预算达到 50% 后的一次性提醒
- 日/周/月/年消费饼图与折线图
- 冲动消费指数、金额、频率、占比和类别构成
- 香港换季预算建议与可编辑比例
- 微信、支付宝、八达通截图/收据 OCR 核对入账
- 相册多选与独立拍照入口，适配 iPhone 文件选择
- 长截图按订单拆分，可逐笔核对、勾选和导入
- CSV、TXT、PDF 账单导入，扫描版 PDF 自动转图 OCR
- CSV 自动排除优惠、余额、退款等非实付金额列
- 英文小票优先识别 Total、Amount Due、Balance Due 等付款总额，忽略 Ref、Txn、订单号和日期中的数字
- HEIC/HEIF 自动转码、方向纠正和超大图片缩放
- 保留原币金额，并要求在跨币种导入前手动填写汇率
- OCR 健康检查、结构化错误、自动重试、访问码和限流
- JSON 备份、恢复和清空记录
- 可从 Safari“添加到主屏幕”

## 本地运行

环境：Windows、Python 3.12。

```powershell
python -m pip install -r server\requirements-local-ocr.txt
python -m pip install -r server\requirements-dev.txt
.\start-local.cmd
```

macOS 13+：

```bash
bash setup-macos.command
bash start-local.command
```

## Windows 开机自动启动

双击：

```text
install-autostart.cmd
```

安装后，Windows 用户登录时会自动在后台启动账豆服务。不会再弹出常驻命令行窗口；服务会自动加载本地 RapidOCR，并在异常退出后重新启动。

- 查看最新 iPhone 地址和二维码：双击 `show-link.cmd`
- 关闭自动启动：双击 `uninstall-autostart.cmd`
- 服务状态：`tmp/zhangdou-service-status.json`
- 运行日志：`tmp/logs/`

如需更改项目目录，请先关闭自动启动，移动目录后在新位置重新安装。Windows 休眠或关机期间服务无法访问；重新唤醒后通常会自动恢复，登录或重启后由启动项重新拉起。

Windows 上打开 `http://127.0.0.1:8765/`。同一 Wi-Fi 的 iPhone 可使用脚本打印的局域网地址。

本地版使用 RapidOCR，不依赖第三方 OCR；首次启动需要加载 ONNX 模型。PWA 离线缓存和完整主屏幕体验建议使用 HTTPS 公网地址。

## 公测部署

公测服务需要一个可访问的 HTTPS 域名，并配置 Google Cloud Vision API Key。

Windows：

```powershell
$env:GOOGLE_VISION_API_KEY = "..."
$env:OCR_ACCESS_TOKEN = "一个较长的邀请访问码"
.\start-production.cmd -Port 8080
```

容器：

```powershell
docker build -f server\Dockerfile -t zhangdou .
docker run --rm -p 8080:8080 `
  -e GOOGLE_VISION_API_KEY="..." `
  -e OCR_ACCESS_TOKEN="..." `
  zhangdou
```

如果系统禁止运行 PowerShell 脚本，请使用上面的 `.cmd` 启动器；它们只为本进程临时绕过执行策略，不修改系统设置。服务本身监听 HTTP，部署平台或反向代理必须终止 HTTPS。用户首次打开网页后，在 iPhone Safari 点击“分享”→“添加到主屏幕”。

生产模式会在以下条件不满足时拒绝启动：

- 未配置 OCR provider 或 API Key
- 未配置 `OCR_ACCESS_TOKEN`

用户需在账豆“设置 → 识图连接”中填写同一个邀请访问码。

## OCR 稳定性设计

1. 服务端统一接收图片，避免浏览器 OCR 引擎加载失败。
2. HEIC 先转 JPEG，EXIF 方向自动纠正，长边超过 3000 px 时缩放。
3. 单用户默认每分钟 20 次、全站每天 500 次识别，可环境变量调整。
4. OCR 网络或 5xx 错误由前端自动重试一次；鉴权、格式和额度错误不盲目重试。
5. 识别、解析和人工核对是同一流程，OCR 结果不会静默入账。
6. 图片只在请求内存中处理，不写入长期存储。

## 环境变量

参考 [server/.env.example](server/.env.example)：

| 变量 | 默认值 | 用途 |
|---|---|---|
| `OCR_PROVIDER` | 空 | `google` 或本地 `rapidocr` |
| `GOOGLE_VISION_API_KEY` | 空 | 云端 OCR 密钥，仅在服务端使用 |
| `OCR_ACCESS_TOKEN` | 空 | 公测邀请访问码 |
| `MAX_UPLOAD_MB` | `15` | 单图/账单大小上限 |
| `MAX_PDF_OCR_PAGES` | `3` | 扫描版 PDF 最多识别页数 |
| `RATE_LIMIT_PER_MINUTE` | `20` | 单 IP 每分钟 OCR 上限 |
| `DAILY_OCR_LIMIT` | `500` | 全站每天 OCR 上限 |
| `TRUSTED_CLIENT_IP_HEADER` | 空 | 反向代理客户端 IP 头；仅在可信代理后设置 |

## 测试

前端单元测试：

```powershell
& '.\.tools\node-v26.13.1-win-x64\node.exe' --test tests/js
```

后端测试：

```powershell
python -m unittest discover -s server\tests -v
```

iPhone 尺寸端到端测试（需要先启动 `start-local.ps1`）：

```powershell
python tests\e2e\test_smoke.py
```

视觉截图输出到 `tmp/e2e/`。

## 目录

```text
index.html                     iPhone PWA 页面
styles.css                     视觉与响应式样式
js/                            数据、分析、图表、OCR 客户端和界面
server/app.py                  静态页面与 OCR/账单 API
server/providers/              云端与本地 OCR 适配器
server/tests/                  后端单元测试
tests/js/                      前端单元测试
tests/e2e/                     Playwright 端到端流程
docs/specs/                    产品设计
docs/superpowers/plans/        实施计划
```

## 数据与隐私

- 账本保存在当前 Safari 本地存储。
- OCR 时图片会发送到用户配置的账豆服务。
- 使用 Google Vision 公测模式时，图片会由账豆服务转交给 Google Cloud OCR。
- 正式扩大公测前应补充公开隐私政策、第三方处理说明、数据删除说明和用量成本告警。

## 已知限制

- `localStorage` 不会在设备间同步；清理 Safari 网站数据会删除账本。
- 汇率不自动联网更新；跨币种导入前需在设置中手动填写当前汇率。
- 目前每次只使用一个 OCR provider，尚未启用跨供应商自动故障切换。
- 限流状态保存在单个服务进程内，扩容为多个实例前需接入共享存储。
- Windows 本地服务只能用于同 Wi-Fi 开发和验收；公众用户应使用云端 HTTPS 服务。
