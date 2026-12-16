; MoPrint modern installer experience + environment bootstrap.
; Electron bundles Chromium/Node, so there is no WebView2/.NET prerequisite.
; Create the per-user data directory and try to ensure the Windows print
; spooler is running. This is best-effort and never blocks the installer.

!define MUI_BGCOLOR "FFFFFF"
!define MUI_TEXTCOLOR "1A1A1A"
!define MUI_LICENSEPAGE_CHECKBOX
!define MUI_LICENSEPAGE_CHECKBOX_TEXT "我已阅读并同意《墨印安装与使用协议》"
!define MUI_LICENSEPAGE_TEXT_TOP "请阅读以下协议，勾选同意后继续安装。"
!define MUI_LICENSEPAGE_TEXT_BOTTOM "只有勾选下方复选框后才能继续安装。"
!define MUI_DIRECTORYPAGE_TEXT_TOP "选择墨印的安装位置。建议使用默认路径，也可以点击「浏览」选择其他文件夹。"
!define MUI_DIRECTORYPAGE_TEXT_DESTINATION "目标文件夹："

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "欢迎安装 墨印"
  !define MUI_WELCOMEPAGE_TEXT "为打印店与日常办公打造的本地打印工作台。$\r$\n$\r$\n• PDF、图片、Word / Excel / PPT 直接打印$\r$\n• 手机下单、规格核对、计价与标签$\r$\n• 文件、订单与收款数据只保存在本机$\r$\n$\r$\n点击「下一步」阅读用户协议，再选择安装位置。"
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customFinishPage
  Function MoPrintStartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  !define MUI_FINISHPAGE_TITLE "墨印已安装完成"
  !define MUI_FINISHPAGE_TEXT "墨印已经准备就绪。$\r$\n$\r$\n桌面与开始菜单快捷方式已创建；双击图标即可打开工作台。$\r$\n所有设置与数据都保存在本机，后续可在「设置」中调整打印方案和更新选项。"
  !ifndef HIDE_RUN_AFTER_FINISH
    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_FUNCTION "MoPrintStartApp"
    !define MUI_FINISHPAGE_RUN_TEXT "立即启动 墨印"
  !endif
  !define MUI_FINISHPAGE_LINK "访问项目主页"
  !define MUI_FINISHPAGE_LINK_LOCATION "https://github.com/allen-zhe/MoYin"
  !insertmacro MUI_PAGE_FINISH
!macroend

!macro customUnWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "卸载 墨印"
  !define MUI_WELCOMEPAGE_TEXT "卸载会移除墨印的程序文件和快捷方式。$\r$\n$\r$\n您的订单、打印设置、标签设置、接收文件与收款记录会保留在本机，不会随程序一起删除。"
  !insertmacro MUI_UNPAGE_WELCOME
!macroend

!macro customHeader
  BrandingText "墨印 MoPrint · 本地打印工作台"
!macroend

!macro customInstall
  CreateDirectory "$APPDATA\moprint"
  CreateDirectory "$APPDATA\moprint\received"

  ; NSIS is a 32-bit process. On 64-bit Windows, System32 is redirected to
  ; SysWOW64; use Sysnative when probing the 64-bit spooler binary.
  IfFileExists "$WINDIR\Sysnative\spoolsv.exe" 0 spooler_check_32
    nsExec::ExecToLog 'net start Spooler'
    Goto spooler_done
  spooler_check_32:
  IfFileExists "$WINDIR\System32\spoolsv.exe" 0 spooler_done
    nsExec::ExecToLog 'net start Spooler'
  spooler_done:
!macroend

!macro customUnInstall
  ; Keep user data on uninstall; the user can remove %APPDATA%\moprint manually.
!macroend
