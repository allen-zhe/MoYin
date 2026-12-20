# 墨印安装器界面（macOS Ventura 风格）

## 结论

安装器不再使用 MUI2 的默认向导布局。`electron-builder` 生成的 NSIS 安装程序保留为**静默安装引擎**，所有可见页面由内置的原生窗口 `MoPrint.InstallerUI.exe` 自绘。窗口在 Windows 上不依赖 Electron 或 WebView2，只依赖 Windows 10/11 自带的 .NET Framework 4.x。

视觉锚点：

- macOS Ventura 及以上版本安装器的窗框、交通灯按钮、居中的应用图标与克制的留白；
- 浅冷灰渐变背景 + 半透明白色磨砂面板，不使用强烈阴影；
- 窗口圆角 28px、卡片 16–20px、按钮 / 输入框 / 进度条统一 12px 圆角；
- 位置与间距以 8px 网格为基础；
- 字体优先 `SF Pro Display / SF Pro Text`，其次 `PingFang SC`，Windows 未安装苹果字体时回退到 `Segoe UI Variable`、`Microsoft YaHei UI`。不随安装包分发苹果字体。

## 结构

| 文件 | 作用 |
| --- | --- |
| `build/InstallerUI.cs` | 窗口、页面、控件、UAC、进度与卸载逻辑（C# / WinForms，自绘） |
| `build/InstallerUI.manifest` | DPI 感知与 `asInvoker` 清单 |
| `build/license-ui.txt` | 协议页内容，编译时嵌入 EXE |
| `build/icon.png` | 欢迎页 / 进度页 / 完成页图标，编译时嵌入 EXE |
| `build/installer.nsh` | NSIS 的 `customInit` 和 `customUnInit` 启动器，仅负责启动窗口；安装 / 卸载引擎不变 |
| `tools/build-installer-ui.js` | 生成版本信息与安装体积，调用 `csc.exe` 编译窗口 |
| `tools/build-prefs.js` | 原有的打印辅助 C# / Office 转换辅助 |

## 启动链路

### 安装

1. 用户双击 `墨印-版本-安装版.exe`（NSIS 安装器）。
2. NSIS 在 `.onInit` 阶段执行 `customInit`：把内嵌的 `MoPrint.InstallerUI.exe` 复制到 `%TEMP%` 并启动。
3. 用户在原窗口完成：欢迎 → 同意协议 →（仅为我 / 所有用户 + 安装位置）→ 进度 → 完成。协议必须勾选，否则不能继续。
4. 点击「安装」后，窗口以同一安装程序为内核启动：

   ```text
   <setup>.exe /S /currentuser /D=<安装路径>
   <setup>.exe /S /allusers  /D=<安装路径>
   ```

   `/D=` 必须是最后一个参数，路径不加引号（NSIS 会读取剩余命令行直到结尾）。
5. NSIS 静默完成原有全部安装动作：解包、旧版卸载、快捷方式、注册表、卸载程序和自启动打印服务检查。
6. 窗口轮询目标目录大小显示进度；安装进程退出码为 0 后显示完成页。已有安装选择为升级时，窗口显示「检测到已安装 x.y.z」并保留数据。
7. 「所有用户」在需要时通过 `runas` 单独提权；当前窗口自身始终以 `asInvoker` 运行。

### 卸载

`customUnInit` 使用同样的内嵌窗口，并传入安装目录和安装模式。窗口确认后调用安装目录内的 `Uninstall 墨印.exe /S /allusers|/currentuser`。用户订单、设置和收款记录仍由原有卸载行为保留。

### 回退

如果 UI 文件未能复制，NSIS 会继续执行普通向导页面，不会让用户停在没有窗口的状态。这个回退页面不是主界面。

## 改颜色、字体与文案

- 颜色集中在 `InstallerUI.cs` 的 `Theme` 类；圆角弧度使用 `_scale` 乘以设计值，保持 100% / 125% / 150% DPI 下比例一致。
- 文案直接位于 `InstallerUI.cs` 的页面绘制函数中；协议页文字在 `build/license-ui.txt`。
- 若机器安装了 SF Pro / PingFang，`Fonts.Pick` 会优先使用；Windows 上默认展示为系统可变字体（`Segoe UI Variable Display/Text`），中文自动回退到微软雅黑 UI。
- 替换应用图标时替换 `build/icon.png` / `build/icon.ico`，重新运行构建脚本即可。

## 构建与预览

```powershell
npm run dist
```

该命令会在 `electron-builder --dir` 和版本写入之后执行 `node tools/build-installer-ui.js`，所以 UI EXE 中嵌入的版本号与安装体积总是与本次构建一致，然后再生成 NSIS 安装器。

只预览界面（不会安装任何文件）：

```powershell
build\MoPrint.InstallerUI.exe --preview D:\temp\moprint-installer-preview --ignore-installed --version 1.5.14
```

镜像会生成欢迎、协议、勾选协议、安装选项、安装进度、完成、卸载确认、卸载进度、卸载完成九张 PNG。

## 验证边界

- 已验证：安装器真实启动、欢迎 → 协议勾选 → 安装选项页面切换、已有安装检测、当前用户 / 所有用户选项、自定义安装位置字段、预览截图。
- 为避免改写当前电脑上的真实墨印安装与注册表，本次没有实际完成安装或卸载；静默安装内核沿用 1.5.5 已经使用并验证过的 electron-builder NSIS 引擎，仅替换了可见界面。
