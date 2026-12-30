# 用 Agent 安装 X 媒体复制 · v0.5.3 测试版

**完成标准**　为当前用户装好 Mac 剪贴板助手，在用户日常使用的 Google Chrome 中加载扩展，并确认扩展弹窗显示 **v0.5.3** 和 **已就绪**。

本指南供能操作本机的 Agent 使用。只想把任务交给 Agent 的用户，可以复制 [README 中的安装请求](https://github.com/ninja0404/x-media-copy/tree/v0.5.3#让-agent-帮你安装)。

## 1. 确认环境

- 需要 macOS 13 或更高版本、Apple 芯片或 Intel 处理器、Google Chrome 140 或更高版本。用 `sw_vers -productVersion` 和 Chrome 的「关于 Google Chrome」核对。其他系统或浏览器不适用。
- 使用当前登录的普通用户。以下命令使用 macOS 自带的工具，无需 Git、Xcode、Node.js、Homebrew 或 FFmpeg。无需克隆仓库或运行源码中的 `install.command`。
- 如果 Chrome 已有「X 媒体复制」，先核对版本和弹窗状态。同版已就绪可直接跳到第 5 步，已有更高版本时不要降级。若电脑有多个 Chrome 个人资料，使用用户指定的那一个。

## 2. 下载安装包并核对 SHA-256

只使用 [v0.5.3 Release](https://github.com/ninja0404/x-media-copy/releases/tag/v0.5.3) 的 `.pkg` 附件。GitHub 自动生成的源码压缩包不含编译好的助手。以下命令仅下载和校验文件，成功后打印安装包的绝对路径。

```sh
set -eu
pkg="$(/usr/bin/mktemp -d)/X-Media-Copy-0.5.3-macOS.pkg"
/usr/bin/curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
  --connect-timeout 15 --max-time 120 --output "$pkg" \
  'https://github.com/ninja0404/x-media-copy/releases/download/v0.5.3/X-Media-Copy-0.5.3-macOS.pkg'
printf '%s  %s\n' '17a7a863b2c0185e7376c9948a4b8f5437524ec51e3b79f87d59fa8126130e6c' "$pkg" | /usr/bin/shasum -a 256 -c -
printf '%s\n' "$pkg"
```

下载失败或校验不通过时停止。校验值只能核对文件内容，不能证明发布者身份。网络受限时可请用户从同一 Release 下载，仍需核对相同的 SHA-256。

## 3. 为当前用户安装并验证助手

先告知用户，测试包**未经 Developer ID 签名和 Apple 公证**，会在当前用户的资源库中放入扩展和助手，并向 Chrome 注册本机通信。扩展可在 X 和 Twitter 页面识别媒体，从 X 的媒体域名获取文件，通过助手写入系统剪贴板。首次点击相机时，Chrome 会请求可选的「所有网站」访问权限，用于截取帖子画面。安装时无需授予该权限，拒绝后仍可复制原媒体。用户确认信任来源并同意安装后再继续。

在同一终端执行下方命令。若 Agent 每次都启动新终端，先将 `pkg` 设为第 2 步输出的绝对路径。不要使用 `sudo`。如果 macOS 阻止安装，停止并报告原始提示，保留系统安全保护。

```sh
/usr/sbin/installer -pkg "$pkg" -target CurrentUserHomeDirectory
```

安装成功后运行以下检查。它只查询本机助手的能力，不读取或改写剪贴板。

```sh
set -eu
app="$HOME/Library/Application Support/X Media Copy"
host="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/local.x_media_copy.json"
/usr/bin/plutil -extract version raw -o - "$app/extension/manifest.json"
/usr/bin/plutil -extract path raw -o - "$host"
/usr/bin/plutil -extract allowed_origins.0 raw -o - "$host"
/usr/bin/printf '\021\000\000\000%s' '{"action":"ping"}' | "$app/clipboard" | /usr/bin/tail -c +5
```

依次核对版本 `0.5.3`、当前用户的 `$app/clipboard` 绝对路径和 `chrome-extension://fmofbpelabmkegjgoljnhmdnddapmcgm/`。最后一行 JSON 中 `ok` 和 `hls` 都应为 `true`。缺少输出或结果不符时停止并报告失败的检查项。

## 4. 在用户的 Chrome 中加载

如果 Agent 无法操作 Chrome 内部页面或系统选择框，请把本节步骤和路径给用户，等用户操作后再核对结果。

1. 在地址栏打开 `chrome://extensions/`，开启「开发者模式」。
2. 首次安装时点击「加载已解压的扩展程序」。在选择窗口按 **⌘⇧G**，粘贴下面的目录，按回车，然后点「选择」。路径末尾必须是 `extension`。

   ```text
   ~/Library/Application Support/X Media Copy/extension
   ```

3. 若已从上述目录加载，在扩展卡片点「重新加载」即可。若此前加载了源码目录，提示用户核对来源，不自动移除已有扩展。
4. 核对扩展 ID 为 `fmofbpelabmkegjgoljnhmdnddapmcgm`。在工具栏的扩展菜单中打开「X 媒体复制」，确认弹窗显示 **v0.5.3** 和 **已就绪**。刷新已打开的 X 页面。

## 5. 反馈安装结果

分别说明助手检查、Chrome 扩展版本和弹窗状态。没有看到弹窗时，说明待用户核实的步骤。若显示「助手未连接」或「需更新助手」，对照第 3 步检查当前用户、注册路径和助手响应，再核对实际加载目录及扩展 ID。

如用户还要求实测，说明这会覆盖剪贴板。经同意后，在 X 的媒体上点击复制，看到「已复制」后在访达的临时文件夹按 **⌘V**，检查文件格式和内容。如需检查帖子截图，点击「更多」左侧的相机，由用户决定是否授权。看到「已复制帖子截图」后，在 Mac 的「预览」中按 **⌘N** 检查完整画面和底部互动栏。不要发到聊天窗口。未做这一步时，只报告安装和连接状态。
