# 墨印 MoPrint 技术说明

本文说明墨印的内部结构、打印管线、拼版与数据流，供二次开发和后续维护使用。

## 1. 维护入口

从用户操作定位到业务规则，再选对应的回归测试。下表中的脚本位于 `tools/`。

| 维护任务 | 实现入口 | 回归测试 |
| --- | --- | --- |
| 手机接收与订单恢复 | `electron/receiver.js`、`inbox.js`、`src/lib/receive.js` | `test-mobile-order.mjs` |
| 二维码、换网与证书 | `electron/receiveNetwork.js`、`receiveTls.js`、`src/components/ReceiveDialog.jsx` | `test-receive-network.mjs`、`test-receive-tls.mjs` |
| 预览、选页、提交和计费 | `src/lib/pdf.js`、`print.js`、`printRun.js` | `test-print-run.mjs` |
| 多份排序和实际尺寸 | `electron/printOrder.js`、`printer.js`、`pdfExport.js`、`build/PrintJob.cs` | `test-print-order.mjs`、`test-print-scaling.ps1` |
| 回执、收款与清理 | `src/lib/printRecord.js`、`electron/receiveCleanup.js`、`store.js` | `test-print-record.mjs` |
| 桌面配色 | `src/lib/appearance.js`、`src/components/Appearance.jsx`、`src/workspace.css` | `test-appearance.mjs`、`test-workspace-ui.cjs` |
| 堆叠编号与客户选择 | `src/lib/workbench.js`、`electron/stackFolder.js`、`src/components/CustomerDialog.jsx` | `test-workbench.mjs` |
| 端到端界面交互 | `electron/mobile/`、`src/MainApp.jsx`、`src/components/` | `test-mobile-ui.cjs` |

主窗口 `MainApp` 维护业务状态，独立快捷窗口 `QuickApp` 通过 IPC 汇报打印结果。渲染进程通过 `electron/preload.js` 暴露的接口调用 `electron/main.js`。文件读写、证书、网络监听和驱动程序由主进程负责。

桌面主题保存在本机设置。预设对应色值，选择自定义时 `appearance` 为 `custom`，原色另外存于 `customAccent`。界面通过 `themeStyle` 计算按钮与背景，独立窗口从同一份快捷打印快照取得主色。不要把应用配色传到标签 HTML、打印文档或文件预览中。未设置配色的历史数据默认显示海湾蓝。

## 2. 文件进入与归堆

手工拖入文件时，预加载脚本通过 `webUtils.getPathForFile` 获取路径，主进程读取元数据。添加到已有堆叠时检查重复路径。监听目录的文件稳定后，只续接十分钟内尚未打印、尚未分配客户的自动整理堆叠。

工作台序号由当前未归档堆叠的名称推导，旧版的 `counters.stackSeq` 不再参与计算。归档和删除释放序号，恢复时在状态更新函数内检查冲突。文件夹通过独占创建隔离。标签、统计和归档显示 `orderNumber`，流水和打印回执使用完整的 `stack.id`。

本机名单 `customers` 保存姓名和门店会员标志。订单保留姓名与标志的快照，移除名单条目不更改既有订单。主窗口负责持久化，独立快捷窗口发送单次增删和选择，通过 `quick:ready` 取最新快照，避免覆盖刚切换的客户。

手机每次提交独立成单。恢复时按文件 ID 去重，不能按时间或顾客姓名合并。用户还可以向手机堆叠追加电脑文件，订单的 `source` 和每个文件的 `source` 必须分别保留。

## 3. 页面与坐标

- `pdf.js` 使用 PDF.js 读取 PDF，首页缩略图为 JPEG，打印页面为 PNG。自动分辨率使用文档 300 DPI、图片 600 DPI。Office 文件先经 `electron/office.js` 转成 PDF。
- `format.js` 的 `parsePageRange` 对每个文件单独展开页码，先限制上下界再循环。页码从 1 开始，图片只有第 1 页。估价使用已知页数，最终以渲染后提交的页数计费。
- `analyzeCanvas` 将长边缩至最多 512 像素。任一 RGB 通道小于 245 的像素计为非白，非白占比小于 0.1% 时判空。浅色水印和极少文字可能受采样影响。拼版另用 150 DPI 成品画布。
- `widthsPt` 保存原始物理宽度，单位为点，每英寸 72 点。PDF 使用原始页宽，文本使用 A4 宽度，图片按每英寸 96 像素换算。C# 绘图换算到百分之一英寸。不要用渲染后的位图宽度推断原始尺寸。

## 4. 提交与打印回执

1. `StackDetail` 处理勾选、规格、份数和顺序。手机订单从快捷入口进入时先打开复核页。默认纯图片合并，含文档时按文件拆分任务。
2. `runBatches` 预渲染下一批，串行提交当前批。`preparePrint` 返回的 `files` 只含有可打印页面的文件。页码超界或跳过空白可能让整批变为空。
3. `executePrint` 把位图交给 `print:images`。主进程写临时图片和任务配置，由 `PrintJob.exe` 交给 Windows。标签使用 `print:html`，缺少打印助手时也会回退到 Chromium。内置 PDF 检查机走 `pdf:export`，导出仅记任务，不记收款、不清理原件。
4. `buildPrintOrder` 先展开份数，驱动份数固定为 1。页索引从 0 开始，-1 表示双面补白。关闭逐份时单面逐页复制，双面成对复制正反面。修改这里也要核对 C# 的 `BuildFallbackOrder` 和检查 PDF 的方向与页序。
5. `runBatches` 的 `sent` 和 `pages` 仅记录已确认的批次。中途取消、失败或跳过部分文件时，已有回执保留为部分完成。若驱动超时，先核对系统队列再补打。队列确认无法证明纸张已经输出。
6. `recordPrint` 生成新的堆叠和可选收款流水，`recordStackJob` 将两者一起写回。普通打印和拼版共用此规则。快捷打印累计到 `quick`，标签成功后才清空。模拟打印会走本地订单和收款流程，测试请使用隔离数据。

打印机能力由 `PrintCaps.exe` 读取。`PrintPrefs.exe` 在驱动属性页读取并保存 DEVMODE。变更打印机、纸张、色彩或双面时要作废旧 DEVMODE。拼版按成品纸张和翻转方式校验，避免使用不兼容的原档位参数。

## 5. 长图分割与拼版

`src/lib/imposition.js` 负责长图分割、A4 拼到 A3、小册子、多页合一和重复拼版。A4 竖页左右排在横向 A3 上，横页上下排在纵向 A3 上。小册子按四页的倍数补齐，再排骑马钉顺序。重复拼版只记选中页所属文件，长图分割只记实际使用的图片。

## 6. 标签

`labelDataForStack` 生成客户、订单号、页数、金额和付款状态等字段，`makeQr` 编码本地文本摘要。自动标签使用提交后的订单快照，避免沿用提交前的付款状态。可独立指定标签打印机、纸张、缩放和九宫格位置。

## 7. 计价与收款

- 面数按正文输出页计算，包含份数，不含补白。用纸按各批次分别计算，双面每批向上取整后乘份数。例如 1 页和 3 页两个独立任务各印两份，合计 8 面、6 张。合并为一个任务则为 8 面、4 张。
- 按份计费时一个独立非空任务算一份，再乘份数。手机按文件逐项估算并另列装订费，柜台按实际选择和合并方式累计计价数量后套用阶梯与折扣。二者在合并或折扣条件变化时可能不同。修改单价算法要对照 `electron/mobileOrder.js` 和 `src/lib/pricing.js`。
- `frozenAmount` 是累计打印费，`settledAmount` 是已结金额。`outstanding` 按分计算剩余应收。没有新字段的历史已付订单以原冻结金额作为已结金额。仅手动关联并有 `memberLinked` 标志的堆叠适用会员自动收款。补收单独记流水，关联退款扣减已结金额。
- `output.pages` 和 `output.sheets` 在每次成功提交后累计，不能从清理后的文件列表或最近 120 条任务重算。旧记录仅估算面数，未知张数不加入合计。打印统计按订单最后打印日期汇总，期间净收款按流水登记时间计算。

## 8. 手机传输

`ReceiveServer` 监听本机 IPv4 网卡，默认端口 18666，被占用时顺延。启动和切换串行执行。刷新相同配置会复用连接码，切换协议或证书内容后重启监听并换码。

`receiveTls.js` 在主进程读取证书和私钥。设置只保存路径及域名。HTTPS 自检直连所选网卡，以域名校验证书。DNS 查询只用于判断地址是否匹配。即使同一域名和端口仍在使用，网卡地址变化后也要丢弃旧的自检结果。启用 HTTPS 后，启动失败不能自动改为 HTTP。

手机页面位于 `electron/mobile/`。每单最多 12 个正文和一个可选封面，单文件最多 200 MB。服务端通过 `x-order-id` 缓存近期提交回执。成功后先写 `received-files.json`，再发 IPC。只有 `state.json` 原子替换后才确认已入库的文件。

## 9. ERP 适配层

`src/lib/erp.js` 定义以下接口。

```js
pushOrder(order)
pushPayment(payment)
fetchCustomer(query)
upsertCustomer(customer, { includeContact: false })
testConnection()
```

主进程通过 `erp:request` 和 `net.fetch` 发送请求。设置中启用并填写接口地址后，普通堆叠打印会推送已提交文件。开启自动同步收款后，人工登记的流水也会推送。未启用时不会请求 ERP。

客户档案接口使用 POST /moprint/customers/search 和 POST /moprint/customers/upsert。写入以门店内稳定的客户 id 为键，ERP 应按门店和 id 幂等更新，不能靠姓名合并。默认仅发送 id、name、member。显式传入 includeContact: true 且使用 HTTPS 时，才包含 phone 及 delivery（method、area、building、unit、room、extra、address）。未提供的字段应保持不变。当前不自动调用档案写入接口。普通订单同步仍可包含姓名、订单标题和文件名。

## 10. 持久化与清理

用户数据目录中的 state.json 为明文 JSON。customers 保存常客档案，settings.deliveryAreas 保存小区和可选层级，stacks[].delivery 保存本单快照。手机接收队列在写入成功前也会临时持有本单信息。请限制本机数据目录和备份访问权限。手机端只接收公开地址名录，不能按姓名获取档案。

普通保存由前端和主进程分别防抖。自动清理必须携带本次任务 ID，主进程先强制写盘。写盘失败时不移动文件。清理请求不写入持久化状态，重启后不会重放。

`receiveCleanup.js` 核对任务结果、来源、最后打印任务 ID、文件大小和接收时修改时间。局部页码、部分完成、模拟、检查 PDF、封面、本地原件和缺少时间信息的旧上传件均保留。只有系统确认移入回收站后，前端才移除相应文件记录。

撤销使用整个堆叠列表的快照。新手机订单到达和堆叠打印入账后，清空旧快照，防止撤销覆盖新订单及打印回执。退出时主进程刷新待写状态。

## 11. 安装与环境

- NSIS 安装向导展示 AGPLv3，必须同意。
- 支持自定义安装目录、桌面/开始菜单快捷方式。
- `build/installer.nsh` 创建 `%APPDATA%\moprint`，在 `Sysnative` / `System32` 中探测 `spoolsv.exe`，静默尝试启动 Print Spooler；探测失败也不会弹出阻断式警告。
- Electron 自带 Chromium/Node，无需额外安装 WebView2；`PrintPrefs.exe` 使用 Windows 自带的 .NET Framework 4.x，只需系统打印后台服务正常。

## 12. 回归检查

在 Windows 项目根目录执行。先安装项目依赖，HTTPS 测试还需要可从命令行调用的 OpenSSL。

```powershell
npm run build
node tools/build-prefs.js
Get-ChildItem tools/test-*.mjs | ForEach-Object {
  node $_.FullName
  if ($LASTEXITCODE -ne 0) { throw $_.Name }
}
powershell -NoProfile -ExecutionPolicy Bypass -File tools/test-print-scaling.ps1
.\node_modules\.bin\electron.cmd tools/test-mobile-ui.cjs
```

界面测试使用隐藏窗口、临时数据和模拟 IPC。尺寸测试调用 C# 计算函数。涉及真实驱动的改动还需用实体打印机核对出纸方向、边距和翻转。
