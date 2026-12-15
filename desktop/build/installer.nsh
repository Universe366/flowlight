; 自定义卸载页：让用户选择是否同时删除本地数据。
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "TextFunc.nsh"

; 固定为当前用户安装，跳过 electron-builder 默认的“为哪位用户安装”页，安装器更干净。
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!define MUI_FINISHPAGE_TITLE "流光已安装"
!define MUI_FINISHPAGE_TEXT "网页、字幕与笔记，都收进流光。$\r$\n点击「完成」即可开始使用。"
!define MUI_FINISHPAGE_RUN_TEXT "启动 流光"

!ifndef BUILD_UNINSTALLER
Var bsubDirEdit
!endif

!ifdef BUILD_UNINSTALLER
Var DeleteAppData
!endif

; 安装目录：浏览/输入一个已存在的父目录后，立刻把输入框补成
; 「父目录\流光」，不用等到安装阶段。
; 目录页默认是「输入变化时校验」，所以 .onVerifyInstDir 能拿到刚选中的目录。
; 输入 $R0，输出 $R0：去掉末尾反斜杠，并补上程序文件夹（如果还没有）。
Function bsubNormalizeDir
  ${If} $R0 == ""
    Return
  ${EndIf}
  ; 已经是一个包含程序文件的真实安装目录时原样保留，覆盖升级不追加 Flowlight。
  StrCpy $R3 0
  IfFileExists "$R0\流光.exe" 0 +2
    StrCpy $R3 1
  IfFileExists "$R0\Flowlight.exe" 0 +2
    StrCpy $R3 1
  IfFileExists "$R0\Shizi.exe" 0 +2
    StrCpy $R3 1
  ${If} $R3 == 1
    Return
  ${EndIf}
  StrCpy $R1 "$R0" 1 -1
  ${If} $R1 == "\"
    StrCpy $R0 "$R0" -1
  ${EndIf}
  StrLen $R1 "Flowlight"
  StrCpy $R2 "$R0" "" -$R1
  ${If} $R2 != "Flowlight"
    StrCpy $R0 "$R0\Flowlight"
  ${EndIf}
FunctionEnd

Function .onVerifyInstDir
  ; 只处理已经存在的目录：用户正在逐字输入不存在的新路径时不要乱建目录。
  IfFileExists "$INSTDIR\*.*" 0 bsubVerifyDone

  StrCpy $R0 "$INSTDIR"
  Call bsubNormalizeDir
  StrCmp $R0 "$INSTDIR" bsubVerifyDone

  StrCpy $INSTDIR "$R0"
  CreateDirectory "$INSTDIR"

  ; 让目录页输入框立刻显示追加后的完整路径。
  FindWindow $0 "#32770" "" $HWNDPARENT
  ${If} $0 != 0
    GetDlgItem $0 $0 1019
    ${If} $0 != 0
      SendMessage $0 0x000C 0 "STR:$INSTDIR"
    ${EndIf}
  ${EndIf}

bsubVerifyDone:
FunctionEnd

!macro customWelcomePage
  Page custom bsubWelcomePageShow
  Function bsubWelcomePageShow
    !insertmacro MUI_HEADER_TEXT "安装 流光" "网页、字幕与笔记的随身工作台"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}

    File /oname=$PLUGINSDIR\liuguang-welcome.bmp "${BUILD_RESOURCES_DIR}\installerWelcome.bmp"
    ${NSD_CreateBitmap} 0 0 100% 68u ""
    Pop $0
    ${NSD_SetImage} $0 "$PLUGINSDIR\liuguang-welcome.bmp" $1

    ${NSD_CreateLabel} 0 76u 100% 40u "点击「下一步」选择安装位置。数据默认保存在安装目录下的 data 文件夹；安装程序不会删除你已有的个人数据，也不会改动原有设置。"
    Pop $0

    nsDialogs::Show
  FunctionEnd
!macroend

!macro customPageAfterChangeDir
  Page custom bsubOptionsPageShow bsubOptionsPageLeave
  Function bsubOptionsPageShow
    ; 已有安装时沿用注册表里的原安装位置；只有全新安装才用英文默认目录。
    ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
    ReadRegStr $1 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $0 == ""
    ${AndIf} $1 == ""
      StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Flowlight"
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "选择安装位置" "流光会安装到这里"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}

    File /oname=$PLUGINSDIR\liuguang-options.bmp "${BUILD_RESOURCES_DIR}\installerWelcome.bmp"
    ${NSD_CreateBitmap} 0 0 100% 68u ""
    Pop $0
    ${NSD_SetImage} $0 "$PLUGINSDIR\liuguang-options.bmp" $1

    ${NSD_CreateLabel} 0 76u 100% 14u "安装位置"
    Pop $0
    ${NSD_CreateText} 0 91u 52% 14u "$INSTDIR"
    Pop $bsubDirEdit
    ${NSD_CreateButton} 54% 91u 22% 14u "浏览..."
    Pop $0
    ${NSD_OnClick} $0 bsubBrowseDir
    ${NSD_CreateButton} 78% 91u 22% 14u "恢复默认位置"
    Pop $0
    ${NSD_OnClick} $0 bsubRestoreDir

    ${NSD_CreateLabel} 0 112u 100% 40u "数据默认保存在安装目录下的 data 文件夹。卸载时默认彻底清理程序、数据与注册信息；可在卸载页取消勾选“同时删除本地数据”保留个人数据。"
    Pop $0

    nsDialogs::Show
  FunctionEnd

  Function bsubBrowseDir
    nsDialogs::SelectFolderDialog "选择流光安装位置" "$INSTDIR"
    Pop $R0
    ${If} $R0 == error
      Return
    ${EndIf}
    Call bsubNormalizeDir
    SendMessage $bsubDirEdit 0x000C 0 "STR:$R0"
  FunctionEnd

  Function bsubRestoreDir
    SendMessage $bsubDirEdit 0x000C 0 "STR:$LOCALAPPDATA\Programs\Flowlight"
  FunctionEnd

  Function bsubOptionsPageLeave
    ${NSD_GetText} $bsubDirEdit $R0
    Call bsubNormalizeDir
    ${If} $R0 == ""
      MessageBox MB_OK|MB_ICONEXCLAMATION "请选择安装位置。"
      Abort
    ${EndIf}
    StrCpy $INSTDIR "$R0"
    CreateDirectory "$INSTDIR"
  FunctionEnd
!macroend

!macro customUnWelcomePage
  Function un.bsubDeleteDataPageShow
    !insertmacro MUI_HEADER_TEXT "卸载 流光" "选择是否保留本地数据"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}

    ${NSD_CreateCheckbox} 0 0 100% 14u "同时删除本地数据（推荐：设置、资料库、登录状态、笔记、白板、中转站、缓存、日志、模型）"
    Pop $1
    ${NSD_Check} $1

    ${NSD_CreateLabel} 0 24u 100% 64u "默认勾选：删除程序目录下的 data、旧版本数据目录、自定义数据位置、更新缓存和临时文件，卸载后不残留程序数据。$\r$\n取消勾选：只删除程序文件和系统注册信息，保留个人数据（会在完成页前提示保留位置）。$\r$\n注意：程序注册的默认浏览器、URL 关联、开机启动项和快捷方式始终会清理。"
    Pop $2

    nsDialogs::Show
  FunctionEnd

  Function un.bsubDeleteDataPageLeave
    ${NSD_GetState} $1 $DeleteAppData
  FunctionEnd

  UninstPage custom un.bsubDeleteDataPageShow un.bsubDeleteDataPageLeave
!macroend

; 静默卸载/更新时的数据保留判断：electron-builder 更新会传 /KEEP_APP_DATA，
; 自绘卸载器传 --keep-data。两者都不存在时按原有行为由 $DeleteAppData 决定。
!macro customUnInit
  ${GetParameters} $R0
  ${GetOptions} $R0 "/KEEP_APP_DATA" $R1
  ${IfNot} ${Errors}
    StrCpy $DeleteAppData "0"
  ${EndIf}
  ${GetOptions} $R0 "--keep-data" $R1
  ${IfNot} ${Errors}
    StrCpy $DeleteAppData "0"
  ${EndIf}
!macroend

; 用浅色玻璃的自绘卸载器替换 electron-builder 默认卸载器。
; 原 NSIS 卸载器改名为 resources\uninstall-helper.bin 作为内部执行体，
; 这样安装目录里只显示一个卸载程序，旧版留下的 Uninstall *.inner.exe 也会清理掉。
!macro customInstall
  Delete "$INSTDIR\Uninstall 流光.inner.exe"
  CreateDirectory "$INSTDIR\resources"
  Delete "$INSTDIR\resources\uninstall-helper.bin"
  Rename "$INSTDIR\${UNINSTALL_FILENAME}" "$INSTDIR\resources\uninstall-helper.bin"
  SetOutPath "$INSTDIR"
  File "/oname=${UNINSTALL_FILENAME}" "${BUILD_RESOURCES_DIR}\flowlight-uninstaller.exe"
!macroend

!macro customUnInstall
  ; 移除「默认应用」登记与旧版协议键，避免卸载后残留一个指向不存在程序的浏览器项。
  ; 键与 src/main/defaultBrowser.ts 的 browserRegistrationPlan 一一对应。
  DeleteRegKey HKCU "Software\Classes\ShiziHTML"
  DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Shizi"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Shizi"
  DeleteRegKey HKCU "Software\Classes\Shizi"

  ; Electron 开机启动可能写入 Run / StartupApproved，一并清理。
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "流光"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "拾字"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "shizi"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Shizi"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "流光"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "拾字"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "shizi"

  ; 取消“彻底清理”时，把安装目录 data 挪到用户目录，避免随后 NSIS 删除安装目录时丢失。
  ${If} $DeleteAppData == "0"
    IfFileExists "$INSTDIR\data\*.*" 0 bsubNoPreserveInstallData
      CreateDirectory "$LOCALAPPDATA\Flowlight"
      RMDir /r "$LOCALAPPDATA\Flowlight\data"
      Rename "$INSTDIR\data" "$LOCALAPPDATA\Flowlight\data"
    bsubNoPreserveInstallData:
  ${EndIf}

  ; 更新缓存和临时文件不属于用户数据，始终清理。
  RMDir /r "$LOCALAPPDATA\shizi-updater"
  RMDir /r "$LOCALAPPDATA\bsub-desktop-updater"
  RMDir /r "$INSTDIR\data\.tmp"

  ; 静默卸载/未经过自定义页时 $DeleteAppData 为空：按默认彻底清理处理；只有显式取消勾选（"0"）才保留数据。
  ${If} $DeleteAppData != "0"
    ; 中转站自定义副本目录指针（data\transfer\storage.txt）与分类存储自定义路径列表。
    IfFileExists "$INSTDIR\data\transfer\storage.txt" 0 bsubNoTransferPtr
      FileOpen $0 "$INSTDIR\data\transfer\storage.txt" r
      FileRead $0 $1
      FileClose $0
      ${TrimNewLines} "$1" $1
      StrLen $2 $1
      ${If} $2 > 3
        RMDir /r "$1"
      ${EndIf}
    bsubNoTransferPtr:
    IfFileExists "$APPDATA\shizi-uninstall-paths.txt" 0 bsubNoCategoryPaths
      FileOpen $0 "$APPDATA\shizi-uninstall-paths.txt" r
      bsubCategoryLoop:
        FileRead $0 $1
        StrCmp $1 "" bsubCategoryDone
        ${TrimNewLines} "$1" $1
        StrLen $2 $1
        ${If} $2 > 3
          RMDir /r "$1"
        ${EndIf}
        Goto bsubCategoryLoop
      bsubCategoryDone:
      FileClose $0
    bsubNoCategoryPaths:
    Delete "$APPDATA\shizi-uninstall-paths.txt"
    ; 新版默认数据目录：<安装目录>\data。
    RMDir /r "$INSTDIR\data"
    ; 旧版本默认 userData（AppData / LocalAppData）。
    RMDir /r "$APPDATA\shizi"
    RMDir /r "$APPDATA\bsub-desktop"
    RMDir /r "$LOCALAPPDATA\shizi"
    RMDir /r "$LOCALAPPDATA\bsub-desktop"
    ; 用户可能在设置里把数据迁到了其它位置：读取指向文件一并删除。
    IfFileExists "$APPDATA\shizi-location.txt" 0 bsubLegacyPointer
      FileOpen $0 "$APPDATA\shizi-location.txt" r
      Goto bsubReadPointer
    bsubLegacyPointer:
    IfFileExists "$APPDATA\bsub-desktop-location.txt" 0 bsubNoCustomData
      FileOpen $0 "$APPDATA\bsub-desktop-location.txt" r
    bsubReadPointer:
      FileRead $0 $1
      FileClose $0
      ${TrimNewLines} "$1" $1
      StrLen $2 $1
      ${If} $2 > 3
        RMDir /r "$1"
      ${EndIf}
    bsubNoCustomData:
    Delete "$APPDATA\shizi-location.txt"
    Delete "$APPDATA\bsub-desktop-location.txt"
    ; 迁移后尚未删除的旧目录列表。
    IfFileExists "$APPDATA\shizi-cleanup.txt" 0 bsubLegacyCleanup
      FileOpen $0 "$APPDATA\shizi-cleanup.txt" r
      Goto bsubReadCleanup
    bsubLegacyCleanup:
    IfFileExists "$APPDATA\bsub-desktop-cleanup.txt" 0 bsubNoCleanup
      FileOpen $0 "$APPDATA\bsub-desktop-cleanup.txt" r
    bsubReadCleanup:
      bsubCleanupLoop:
        FileRead $0 $1
        StrCmp $1 "" bsubCleanupDone
        ${TrimNewLines} "$1" $1
        StrLen $2 $1
        ${If} $2 > 3
          RMDir /r "$1"
        ${EndIf}
        Goto bsubCleanupLoop
      bsubCleanupDone:
      FileClose $0
      Delete "$APPDATA\shizi-cleanup.txt"
      Delete "$APPDATA\bsub-desktop-cleanup.txt"
    bsubNoCleanup:
    ; 转写过程中产生的 bsub-asr-*、shizi-* 临时目录（异常退出时可能残留）。
    FindFirst $0 $1 "$TEMP\bsub-asr-*"
    ${Do}
      StrCmp $1 "" doneAsr
      RMDir /r "$TEMP\$1"
      FindNext $0 $1
    ${Loop}
    doneAsr:
    FindClose $0
    FindFirst $0 $1 "$TEMP\shizi-*"
    ${Do}
      StrCmp $1 "" doneShizi
      RMDir /r "$TEMP\$1"
      FindNext $0 $1
    ${Loop}
    doneShizi:
    FindClose $0
  ${EndIf}

  ; 无论是否保留个人数据，都清理旧版遗留的指向文件 / 清理列表文件本身。
  Delete "$APPDATA\shizi-location.txt"
  Delete "$APPDATA\bsub-desktop-location.txt"
  Delete "$APPDATA\shizi-cleanup.txt"
  Delete "$APPDATA\bsub-desktop-cleanup.txt"
  Delete "$APPDATA\shizi-uninstall-paths.txt"
  ; 旧品牌快捷方式与旧安装目录数据残留（换名升级时一并清理快捷方式）。
  Delete "$DESKTOP\拾字.lnk"
  Delete "$DESKTOP\流光.lnk"
  Delete "$SMPROGRAMS\拾字.lnk"
  Delete "$SMPROGRAMS\流光.lnk"
  ; 分类存储位置配置文件本身。
  Delete "$INSTDIR\locations.txt"
  Delete "$APPDATA\shizi\locations.txt"
  Delete "$LOCALAPPDATA\shizi\locations.txt"
!macroend
