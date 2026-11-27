# 账豆现场演示交接说明

## 最稳妥的演示方式

不要把现场网络和临时安装当作主方案。请准备一台已经完成安装、测试过账豆的 Mac 或 Windows 电脑，以及一部与这台电脑成功连接过的 iPhone。

现场主流程：

### Windows

1. Windows 电脑开机并登录。
2. 双击项目根目录的 `start-local.cmd`。

### macOS

1. 安装 Python 3.12。
2. 在终端运行：

   ```bash
   cd 解压后的目录
   bash setup-macos.command
   ```

3. 之后每次演示运行：

   ```bash
   bash start-local.command
   ```

4. macOS 防火墙询问时，允许 Python 接收传入连接。

### 可选：Windows 登录后自动启动

双击 `install-autostart.cmd` 后，Windows 每次登录会自动启动后台 OCR 服务。

- 获取最新 iPhone 地址：双击 `show-link.cmd`
- 关闭自动启动：双击 `uninstall-autostart.cmd`

### iPhone

1. 保持启动窗口打开，不要按 `Ctrl+C`，不要让电脑休眠。
2. 电脑浏览器打开 `http://127.0.0.1:8765/` 作为投影主画面。
3. iPhone 连接电脑所在的同一热点，扫描 `tmp/iphone/zhangdou-access-qr.png`。
4. 用 iPhone 演示拍照/选图、OCR 核对并导入。

## 演示前必须完成

在计划演示的同一台电脑上提前安装。

Windows：

```powershell
python -m pip install -r server\requirements-presentation.txt
```

macOS：

```bash
bash setup-macos.command
```

然后完整做一次：

- 首次语言选择和预算设置
- 手动记一笔消费
- 上传 `presentation/sample-receipt.png`
- 确认 OCR 返回“付款成功”和金额
- 核对后入账
- 打开趋势页并切换日/周/月/年
- 切换中英文
- 确认 iPhone 可访问电脑地址

## 导入演示数据

1. 打开账豆“设置”。
2. 点击“恢复备份”。
3. 选择 `presentation/zhangdou-demo-backup.json`。
4. 回到总览，检查图表、预算颜色、最近记录和冲动消费指数。

演示数据是独立样例，可以在正式演讲前替换，不会影响代码。

## 现场网络建议

优先使用演示 iPhone 的个人热点：

1. iPhone 打开“个人热点”。
2. 演示电脑连接这个热点。
3. Windows 重新运行 `start-local.cmd`；macOS 运行 `bash start-local.command`。
4. 使用脚本打印的新地址和重新生成的二维码。

不要依赖教室或展会 Wi-Fi。现场 Wi-Fi 经常会隔离设备，导致 iPhone 无法访问电脑。

## 推荐人员分工

- 一人负责讲解产品价值和用户流程。
- 一人操作电脑演示总览、预算和图表。
- 一人操作 iPhone 上传截图并核对 OCR。
- 如果只有一人操作，先演示 iPhone OCR，再在电脑上展示入账结果和图表。

## 备用方案

必须携带：

- 2 分钟和 5 分钟版本的产品录屏，MP4 格式。
- `tmp/e2e/` 中的首页、趋势页、OCR 核对页截图。
- `presentation/zhangdou-demo-backup.json` 演示备份。
- 一份 PDF 版产品流程和架构说明。

如果现场 OCR 服务或网络失败：

1. 不在台上安装依赖或排查网络。
2. 立即切到录屏，说明现场限制不影响产品设计。
3. 使用电脑本地页面继续展示账本、预算和图表。
4. 展示预录的 OCR 识别结果和人工核对流程。

## 最后一分钟检查

- 电脑已接通电源。
- 系统睡眠已关闭或设置为至少 2 小时。
- `start-local.cmd` 窗口仍打开。
- 页面顶部显示“识图服务已就绪”。
- iPhone 能打开二维码中的地址。
- 演示备份已导入。
- 录屏和截图能从桌面直接打开。
