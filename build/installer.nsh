; MoPrint installer engine bootstrap.
;
; The NSIS assistant remains the silent installation engine (file extraction,
; registry entries, shortcuts, uninstall data and UAC). Every visible page is
; rendered by the embedded native macOS-style window (MoPrint.InstallerUI.exe).
; The UI drives this same executable with /S and the options collected by the
; window; when the UI is unavailable the normal assistant pages remain as a
; fallback.

!macro customInit
  ${IfNot} ${Silent}
    InitPluginsDir
    SetOutPath "$PLUGINSDIR"
    File /oname=MoPrint.InstallerUI.exe "${PROJECT_DIR}\build\MoPrint.InstallerUI.exe"
    CopyFiles /SILENT "$PLUGINSDIR\MoPrint.InstallerUI.exe" "$TEMP\MoPrint.InstallerUI.${VERSION}.exe"
    IfFileExists "$TEMP\MoPrint.InstallerUI.${VERSION}.exe" 0 mo_install_ui_missing
    Exec '"$TEMP\MoPrint.InstallerUI.${VERSION}.exe" --setup "$EXEPATH" --version "${VERSION}" --exe "${APP_EXECUTABLE_FILENAME}"'
    Quit
    mo_install_ui_missing:
  ${EndIf}
!macroend

!macro customUnInit
  ${IfNot} ${Silent}
    InitPluginsDir
    SetOutPath "$PLUGINSDIR"
    File /oname=MoPrint.InstallerUI.exe "${PROJECT_DIR}\build\MoPrint.InstallerUI.exe"
    CopyFiles /SILENT "$PLUGINSDIR\MoPrint.InstallerUI.exe" "$TEMP\MoPrint.InstallerUI.${VERSION}.exe"
    IfFileExists "$TEMP\MoPrint.InstallerUI.${VERSION}.exe" 0 mo_uninstall_ui_missing
    Exec '"$TEMP\MoPrint.InstallerUI.${VERSION}.exe" --uninstall --setup "$INSTDIR\${UNINSTALL_FILENAME}" --version "${VERSION}" --install-dir "$INSTDIR" --mode "$installMode"'
    Quit
    mo_uninstall_ui_missing:
  ${EndIf}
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
