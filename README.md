# 墨印 MoPrint

**永久免费、开源、本地优先的打印工作台。**
墨印由 **allen-zhe** 维护，遵循 **AGPL-3.0-or-later**，面向打印店、自助打印和日常文件打印场景。

## 门店工作台

左侧切换工作台、已归档和所有订单。文件区上方的数量随搜索和时间范围同步变化。打印进度与收款状态分开统计，已打印且未结清的订单会同时出现在「已打印」和「待收款」。右上角的面板按钮可以展开或收起快捷打印。

- 打开「设置 → 外观与配色」选择六款预设，或用取色器、六位十六进制色值定义主色。选择预设即生效，自定义时点击「应用主色」。恢复默认会切回海湾蓝并保留上次自定义色。
- 新建堆叠和自动整理共用最小可用序号。归档或删除即释放，已有工作单保持原名。恢复时遇到重号会自动换号。查历史单请使用取件单号。
- 点击堆叠或快捷打印上的「散客」，输入姓名或单位，可仅用于本单，也可以保存在本机。选择门店会员后，只有开启「会员自动收款」才会把后续堆叠打印费自动登记为已收。软件不会向顾客扣款。
- 快捷打印已有累计时锁定客户，打印取件标签成功或清除累计后切回散客。清除累计不会生成收款记录。
- 在「已归档」选择「待收款」，核实已收到钱后点「收款」登记余款。部分收款或退款请用「收款与退款」选择对应订单。归档本身不改变付款状态。
- 「取件标签」用于印纸质凭条，二维码包含单号、客户、页数、金额和时间。无需凭条时可以跳过。顾客上传文件请使用「手机传输」。

## 功能

- **文件堆叠**：手动新建、拖拽导入、目录监听、按时间窗口自动归堆。
- **12 个快捷档位**：A4/A3、黑白/彩色、单面/双面短翻/长翻，拖入文件即可打印。
- **PDF / 图片 / 文本**：PDF 页数、缩略图、页码范围、跳过空白页；JPG/PNG/WEBP/BMP/GIF/TIFF；TXT 自动分页。
- **Word / Excel / PPT**：支持 `.doc/.docx/.rtf`、`.xls/.xlsx/.csv`、`.ppt/.pptx`，先转 PDF 再按现有管线渲染打印；自动选择 Microsoft Office 或 WPS，最后回退 LibreOffice。
- **长图分割**：把一张超长图片按 A4/A3 切成多页，可设置页间重叠。
- **文件拼版**：A4 拼到 A3（自动识别横竖）、小册子、多页合一（2/4/6/9 页，方向随成品纸张）、重复拼版。
- **打印设置**：价格方案、单价、阶梯价与满额折扣、颜色、纸张、单双面、方向、打印机分配、导入/导出、批量编辑、Excel 式列宽调节。
- **设置入口**：价格表、装订与封面、打印选项都收在「设置」里；可给价格修改设置密码（安全问题找回），打印选项不受限。
- **打印机能力与自动分配**：首次启动读取每台打印机的彩色/黑白、双面、最大纸张和可用纸张，自动把打印项目分配给匹配的打印机；黑白优先黑白机，无黑白机回退彩色机，A3 优先 A3 机器。打印前校验不支持的颜色/纸张/双面。
- **纸张真实生效**：文档打印由 C# `PrintJob.exe` 设置驱动级纸张/颜色/双面，A3 档位不会再被驱动默认的 A4 覆盖或切分。
- **混合横竖版**：同一堆叠中竖版照片和横版 PDF 混合时，逐页判断方向并逐页切换 A4 横向/纵向，横版 PDF 保持横向，不再被压到竖版。
- **文件目录监听**：左侧「监听文件夹」或设置里选择文件夹后，新出现的 PDF/图片自动进入「自动整理」堆叠；可随时暂停/恢复。
- **合并打印开关**：堆叠详情可按当前选择决定「合并成一个任务」还是「按文件顺序逐个发送」；含 PDF 默认逐文件，纯图片默认合并。奇数页 PDF + 偶数页 PDF 全选打印时不会被拼在一起。
- **照片纸**：支持 5寸/6寸/7寸/8寸（以及 A4/A3/A5/Letter），照片按 300/600 DPI 渲染，可配合「铺满纸张」做无边距照片。
- **PDF 检查机**：新增应用内虚拟打印机「墨印 PDF 检查机」，支持 A3/A4、黑白/彩色；选中后输出 PDF 到任意位置，先检查排版再出纸。
- **高清 PDF**：PDF 以 300 DPI（可选 150/600）渲染为无损 PNG 页面，避免旧版 JPEG 二次压缩；实际矢量透传能力取决于打印机驱动。
- **打印机首选项**：C# `PrintPrefs.exe` 通过 `DocumentProperties`/DEVMODE 打开驱动设置界面，**会带入当前打印项的纸张/双面/彩色**；确认后完整 DEVMODE 存到打印项，打印时用 `SetHdevmode` 生效。
- **取件标签**：二维码、订单号、客户、页数、金额、收款状态、打印机序号、纸张/九宫格位置/缩放。
- **覆盖率估算**：按页面非白像素比例估算墨粉/墨水覆盖率，显示在打印任务与堆叠详情中。
- **收款统计**：今天/昨天/近 7 天/本月/自定义日期，收款、补收、退款流水。
- **手机传输**：电脑开启局域网服务，手机扫码后填昵称/手机号、选纸张颜色上传，电脑自动算页数与报价；文件不经过互联网。
- **收费接口预留**：`src/lib/payments.js` 定义统一支付接口，当前人工确认，微信/支付宝可后续接入。
- **ERP 预留接口**：标准订单/流水/客户适配器，配置后可推送，不启用时完全不联网。
- **桌面体验**：无边框窗口、托盘、窗口置顶、独立快捷打印窗口、撤销/重做、自动保存。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 桌面容器 | Electron 33（Chromium + Node.js） |
| 前端 | React 18 + Vite 5，原生 CSS |
| PDF | PDF.js，页面位图化后排版打印 |
| 打印 | C# `PrintJob.exe`（DEVMODE、逐页方向、双面、颜色）+ Chromium 打印回退；首选项由 C# `PrintPrefs.exe` 打开并保存 DEVMODE |
| Office | C# `OfficeConv.exe` 调 Microsoft Office / WPS 的 COM 接口，或 LibreOffice 无头转换 → PDF |
| 文件监听 | chokidar |
| 手机传输 | Node HTTP 或 HTTPS + busboy，手机端为内联响应式页面 |
| 二维码 | qrcode |
| 数据 | 本机 JSON，原子写入 `%APPDATA%\moprint\state.json` |

## 开发

要求：Windows 10/11，Node.js 20 或 22。

```powershell
npm install
npm run start        # 构建前端并启动 Electron
npm run build        # 只构建前端
npm run dist:dir     # 生成 release/win-unpacked
npm run dist         # 生成安装版 + 便携版
```

`npm run dist` 的流程：

1. 构建前端；
2. 打包 `release/win-unpacked`；
3. `tools/stamp.js` 写入版本信息和图标；
4. 用已打包目录生成 NSIS 安装版与便携版。

## 检查打印（PDF 检查机）

在打印设置、堆叠详情或快捷档位里把打印机选为 **「墨印 PDF 检查机」**，点击打印后会弹出保存对话框，可保存到任意目录。它支持 A3/A4、黑白/彩色配置，并按每一页的实际方向生成 PDF，适合在不耗纸的情况下检查横竖版混排、拼版和边距。

## Word / Excel / PowerPoint

把 `.doc/.docx/.rtf`、`.xls/.xlsx/.xlsm/.csv`、`.ppt/.pptx/.pptm` 拖进堆叠即可：程序先转成 PDF 并缓存，之后与普通 PDF 一样渲染、预览、拼版、打印。

- 转换顺序：Microsoft Office → WPS → LibreOffice；可在「设置 → 启动设置 → Office 转换引擎」固定为仅 Office 或仅 WPS。
- 首次导入时完成转换并统计页数，结果缓存到 `%APPDATA%\moprint\office-cache`，同一文件只转一次。
- 兼容性最好的是 Office；WPS 走它的 Office 兼容接口；LibreOffice 对复杂排版可能有细微差异。

## 安装版

安装包位于 `release/墨印-1.5.13-安装版.exe`：

- 安装向导为 macOS Ventura 风格的原生自绘窗口：圆角窗框、交通灯按钮、浅色磨砂面板、12px 圆角控件与 8px 留白网格；
- 页面包含欢迎、协议确认、安装选项（仅为我 / 为所有用户 + 安装位置）、安装进度与完成页；
- 显示《墨印安装与使用协议》与 AGPLv3 许可说明，必须勾选同意后才能继续；
- 可自由选择安装目录；检测到旧版本时自动带入原安装位置并保留数据；
- 创建桌面与开始菜单快捷方式；
- 安装时静默尝试启动 Windows 打印后台服务并创建 `%APPDATA%\moprint` 数据目录；
- 应用本体自带 Chromium/Node；安装界面使用 Windows 10/11 自带的 .NET Framework 4.x，无需额外下载 WebView2 或 .NET 运行时。

安装界面实现与资源适配说明见 [docs/installer-ui.md](docs/installer-ui.md)。

便携版：`release/墨印-1.5.13-便携版.exe`，双击运行。

## 手机下单

1. 电脑和手机连接同一个 Wi-Fi，或由手机开热点、电脑连接。打开电脑的「手机传输」，用手机扫描当前二维码。
2. 从文件、相册或相机添加内容。每单最多 12 个正文文件，单个文件不超过 200 MB。同名、同大小且修改时间一致的文件会提示重复。
3. 在「打印设置」里批量设置纸张、色彩和单双面。点击单个文件下方的规格，可单独设置或调整顺序。图片固定单面。
4. 选择 1–99 份，两份以上可选逐份或逐页打印。装订方式由柜台配置，支持封面的选项可另附一份 PDF 或图片。
5. 点「查看价格」可在填写取件信息前试算。文档会临时传至柜台电脑读取页数。报价按文件分别计算，另加每份装订费用。调整规格后可重新试算。
6. 点「下一步」，填写昵称和手机号，可给店员留言。提交整单后出示订单号。断线时在原页面重试，同一接收服务会复用最近 256 单中的已有回执。
7. 店员按订单号搜索堆叠，确认规格、留言及装订费用。手机整单预估含装订，打印流水仅含打印费，装订费由柜台另行登记。封面默认不与正文一起打印。

- 每次提交独立成单。若柜台未能持久保存堆叠，下次启动会从待接收队列恢复。
- 接收目录可在「设置 → 手机传输 → 接收目录」里改；默认 `%APPDATA%\moprint\received\日期`。
- 每个文件保留顾客选择的规格、份数与打印顺序；电脑端打开手机订单时自动预填手机选择的份数和逐份 / 逐页方式；选择单个手机文件或全选统一规格时会自动切换打印规格，不一致时勾选框显示红色并提示，打印前需确认。
- 收费接口已预留（`src/lib/payments.js`）：当前是人工确认（标记已付款）；以后接入微信/支付宝时实现同一组 `createPayment / queryPayment / refund` 即可。

端口默认 18666，被占用时自动顺延。接收服务监听本机 IPv4 网卡，文件直接传到电脑。请限制防火墙的允许范围，避免公网端口映射。默认使用 HTTP 明文传输，仅适合可信网络。

### 可选的 HTTPS 加密传输

1. 为这台电脑准备一个独立域名，例如 `print.example.com`。使手机和电脑都将该域名解析到同一块网卡的局域网 IPv4 地址。更换网络后需要更新 A 记录。不要让 DDNS 工具把它覆盖成公网地址。
2. 使用 [Let's Encrypt DNS-01](https://letsencrypt.org/zh-cn/docs/challenge-types/) 或其他受信任的签发机构申请该域名的证书。无需开放公网入站端口。使用 win-acme 时可选择 [DNS 手动验证](https://www.win-acme.com/reference/plugins/validation/dns/manual) 和 [PEM 导出](https://www.win-acme.com/reference/plugins/store/pemfiles)。
3. 把证书链和未加口令的私钥放在当前用户有权读取的本地专用目录。限制私钥的读取权限，避开接收、监听、同步和源码目录。请勿共享私钥或 DNS 密钥。
4. 在「设置 → 手机传输」中打开「HTTPS 加密传输」，只输入域名，选择完整证书链（如 `-chain.pem`）及私钥（`-key.pem`），点「校验并应用」。墨印保存域名和文件路径。校验失败时不会应用新配置，原服务仍按原配置运行。
5. 打开二维码检查本机连接。HTTPS 模式校验信任链和域名，并检查系统 DNS 是否只返回所选网卡地址。若出现 198.18 段的代理地址或旧 IP，请检查 DNS 缓存、代理分流和路由器解析策略。手机也要能解析并直连该地址。遇到证书警告请停止传输并核对配置。

墨印不代管 DNS 或申请证书。请由证书工具负责续期。更新同路径文件后，在空闲时点「刷新地址」重新加载，路径变动请重新选择。已启用 HTTPS 时，启动失败不会自动改为 HTTP。切换协议或更换证书后请重新扫码。

### 扫码连接

「手机传输」窗口打开时每 3 秒检查网络，优先选择 WLAN。有多张网卡时可手动选择与手机相连的那张。切换热点后请等待地址更新，重新扫描当前二维码。若遇到失效提示，可以直接输入电脑显示的 8 位连接码，也可在手机浏览器输入窗口中显示的完整地址，再填连接码。

本机自检只验证电脑能否用当前地址访问自己的接收服务。手机访问后，电脑会显示最近的请求状态。若仍显示「等待扫码」，请检查设备是否在同一网络，热点是否允许设备互访。重新启动接收服务后旧码失效。

### 手机订单回归测试

运行 `npm run build` 后，使用 `node_modules\.bin\electron.cmd tools/test-workspace-ui.cjs release/check-workspace` 可在隔离窗口检查工作台、筛选数量、PDF 缩略图和窄窗口布局。

运行 `node tools/test-workbench.mjs` 检查序号回收、目录隔离和客户切换。

运行 `node tools/test-receive-network.mjs` 检查切网、端口占用、手动连接和过期链接。

安装 OpenSSL 后运行 `node tools/test-receive-tls.mjs` 验证加密上传和 HTTPS 错误处理。测试只在临时子进程中信任测试证书。

运行 `node tools/test-mobile-order.mjs` 检查并发提交、报价、重试及订单恢复。运行 `npm run build` 后，可用以下命令在隐藏的 Electron 窗口内测试手机和柜台界面。测试使用模拟订单、本机回环地址和临时数据目录。

```powershell
node_modules\.bin\electron.cmd tools/test-mobile-ui.cjs release/mobile-preview
```

## 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl + Q` | 显示主窗口 |
| `P` | 打印当前堆叠 |
| `Ctrl + W` | 关闭当前堆叠并打印标签 |
| `Ctrl + E` | 关闭当前堆叠且不打标签 |
| `Ctrl + Z` | 撤销 |
| `Ctrl + Alt + Z` | 重做 |
| `Esc` | 关闭弹窗 / 打印队列 |

## 项目结构

维护前可先看[技术说明与回归测试索引](docs/technical-notes.md)，其中列出了文件来源、打印回执、计费、收款和接收件清理的规则。

```text
electron/
  main.js       窗口、托盘、IPC、打印、打印机首选项、ERP 桥
  preload.js    安全 API
  printer.js    打印机枚举、C# 首选项/打印桥、隐藏窗口回退
  office.js     Office → PDF 转换编排（Office / WPS / LibreOffice）
  receiver.js   局域网接收与整单上传
  receiveTls.js  证书校验及域名解析检查
  receiveCleanup.js  已打印上传件的清理
  mobile/       手机下单 HTML、样式、脚本和插画
  mobileOrder.js 试算与订单报价
  inbox.js      待接收订单队列
  store.js      JSON 原子持久化
  defaults.js   默认价格方案和设置
src/
  MainApp.jsx   主工作台状态与打印流程
  QuickApp.jsx  独立快捷打印窗口
  components/   堆叠、详情、打印设置、标签、统计、拼版等
  lib/printRun.js  打印批次、部分失败和计费
  lib/printRecord.js  打印回执和收款状态
build/
  PrintPrefs.cs  C# 打印机驱动首选项（DocumentProperties/DEVMODE）
  PrintCaps.cs   C# 打印机能力（DeviceCapabilities/PrinterSettings）
  PrintJob.cs    C# 文档打印（PaperSize/Color/Duplex/DEVMODE）
  OfficeConv.cs  C# Office/WPS COM 转 PDF
  InstallerUI.cs 安装 / 卸载窗口（macOS Ventura 风格自绘界面）
  installer.nsh  NSIS 静默安装引擎接入与 UI 启动器
build/
  icon.svg      橙色品牌图标
  license.txt   AGPLv3（安装许可页）
  installer.nsh 安装环境检查
docs/
  technical-notes.md
```

## 开源协议

本项目采用 **GNU Affero General Public License v3.0 or later（AGPL-3.0-or-later）**。你可以自由使用、修改、分发；分发修改版或作为网络服务提供时，需保留同样的自由，并提供对应源码。

完整协议见 [LICENSE](LICENSE)。安装包会在安装向导中展示同一份协议并要求同意。

## 反馈与后续

- 项目主页：`https://github.com/allen-zhe/MoYin`
- 问题反馈：`https://github.com/allen-zhe/MoYin/issues/new/choose`

使用中遇到问题，欢迎附上「系统版本 / 打印机型号 / 操作步骤 / 报错截图」提 Issue；功能建议也走同一个入口。

## 已知边界

- **Office 转换依赖本机套件**：Word/Excel/PPT 需要安装 Microsoft Office 或 WPS；两者都没有时可用 LibreOffice。转换顺序为 Office → WPS → LibreOffice，也可在设置里固定引擎。
- **Excel 按整本工作簿导出 PDF**：多工作表、打印区域、分页符以 Excel/WPS 自身的打印设置为准；没设打印区域的宽表可能被缩到一页或按默认分页。
- **PPT 幻灯片是固定尺寸**：16:9 转出约 13.33×7.5 英寸，选「适合可打印区域」会留白，选「铺满纸张」会裁掉边缘。
- 实际打印质量、双面翻转、纸盒来源由 Windows 驱动决定；驱动不支持的纸张/双面会在打印前校验时提示。
- PDF 按 300/600 DPI 位图化后打印，不做矢量透传；很小的字号建议用 600 DPI。
- 手机传输使用随机连接码，不做账号鉴权，请只在可信 Wi-Fi 使用。
- ERP 接口默认关闭；未配置时不会发起网络请求。
- 便携版未做代码签名，Windows 首次运行可能出现 SmartScreen 提示。
