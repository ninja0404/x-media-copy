# 用 Agent 安装或更新 X 媒体复制

**完成标准**　为当前用户装好 Mac 剪贴板助手，在用户日常使用的 Google Chrome 中加载扩展，并确认扩展版本与本次获取的最新正式版一致，状态为 **已就绪**。

本指南供能操作本机的 Agent 使用。只想把任务交给 Agent 的用户，可以复制 [README 中的安装请求](https://github.com/ninja0404/x-media-copy#让-agent-帮你安装或更新)。

## 1. 确认环境

- 需要 macOS 13 或更高版本、Apple 芯片或 Intel 处理器、Google Chrome 140 或更高版本。用 `sw_vers -productVersion` 和 Chrome 的「关于 Google Chrome」核对。其他系统或浏览器不适用。
- 使用当前登录的普通用户。以下命令使用 macOS 自带的工具，无需 Git、Xcode、Node.js、Homebrew 或 FFmpeg。无需克隆仓库或运行源码中的 `install.command`。
- 如果 Chrome 已有「X 媒体复制」，先记录扩展弹窗里的版本和状态，并确认加载目录。若电脑有多个 Chrome 个人资料，使用用户指定的那一个。

## 2. 获取最新正式版并校验安装包

使用 macOS 自带的 zsh 执行以下命令。先从 [GitHub 最新正式版](https://github.com/ninja0404/x-media-copy/releases/latest) 获取本次的目标版本。以下命令只读取版本、下载和校验文件，不执行安装。

```zsh
set -eu
releases='https://github.com/ninja0404/x-media-copy/releases'
xmc_fetch() {
  /usr/bin/curl -q --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
    --connect-timeout 15 --max-time 120 "$@"
}
url=$(xmc_fetch --output /dev/null --write-out '%{url_effective}' "$releases/latest")
tag=${url##*/}
if [[ "$url" != "$releases/tag/$tag" || ! "$tag" =~ '^v[0-9]+[.][0-9]+[.][0-9]+$' ]]; then
  echo '无法识别最新正式版，已停止。' >&2
  exit 1
fi
version=${tag#v}
printf '目标版本 %s\n' "$tag"
```

按数字逐段比较版本。已安装更高版本时停止，不降级。同版且已就绪时直接到第 5 步。若磁盘上的扩展已更新但 Chrome 仍显示旧版，直接到第 4 步重新加载。

首次安装或需要升级时，在同一 zsh 会话执行下一段。若会话已结束，重新执行上面的命令并核对版本。两个附件都从刚才确定的版本下载，避免混用不同发行版的文件。

```zsh
dir=$(/usr/bin/mktemp -d)
file="X-Media-Copy-$version-macOS.pkg"
pkg="$dir/$file"
base="$releases/download/$tag/$file"
xmc_fetch --output "$pkg" "$base"
xmc_fetch --output "$pkg.sha256" "$base.sha256"
expected=$(<"$pkg.sha256")
actual=$(cd "$dir" && /usr/bin/shasum -a 256 "$file")
if [[ "$expected" != "$actual" ]]; then
  echo '安装包文件名或 SHA-256 不匹配，已停止。' >&2
  exit 1
fi
printf '校验通过 %s\n安装包 %s\n' "$actual" "$pkg"
```

下载失败、缺少附件或校验不通过时停止，不改用旧版或源码压缩包。校验值只能核对文件内容，不能证明发布者身份。

## 3. 为当前用户安装并验证助手

先告知用户，安装包**未经 Developer ID 签名和 Apple 公证**，会在当前用户的资源库中放入扩展和助手，并向 Chrome 注册本机通信。扩展会在安装或重载时自动连接已打开的 X 和 Twitter 页面，识别媒体，从 X 的媒体域名获取文件，通过助手写入系统剪贴板。首次点击相机时，Chrome 会请求可选的「所有网站」访问权限，用于截取帖子画面。安装时无需授予该权限，拒绝后仍可复制原媒体。用户确认信任来源并同意安装后再继续。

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

依次核对第 2 步取得的版本号（去掉开头的 `v`）、当前用户的 `$app/clipboard` 绝对路径和 `chrome-extension://fmofbpelabmkegjgoljnhmdnddapmcgm/`。最后一行 JSON 中 `ok` 和 `hls` 都应为 `true`。缺少输出或结果不符时停止并报告失败的检查项。

## 4. 在用户的 Chrome 中加载

如果 Agent 无法操作 Chrome 内部页面或系统选择框，请把本节步骤和路径给用户，等用户操作后再核对结果。

1. 在地址栏打开 `chrome://extensions/`，开启「开发者模式」。
2. 首次安装时点击「加载已解压的扩展程序」。在选择窗口按 **⌘⇧G**，粘贴下面的目录，按回车，然后点「选择」。路径末尾必须是 `extension`。

   ```text
   ~/Library/Application Support/X Media Copy/extension
   ```

3. 若已从上述目录加载，在扩展卡片点「重新加载」即可。若此前加载了源码目录，提示用户核对来源，不自动移除已有扩展。
4. 核对扩展 ID 为 `fmofbpelabmkegjgoljnhmdnddapmcgm`。在工具栏的扩展菜单中打开「X 媒体复制」，确认弹窗版本与第 2 步的目标版本一致，状态为 **已就绪**。已打开的 X 页面会自动连接，无需刷新。

## 5. 反馈安装结果

分别说明助手检查、Chrome 扩展版本和弹窗状态。没有看到弹窗时，说明待用户核实的步骤。若显示「助手未连接」或「需更新助手」，对照第 3 步检查当前用户、注册路径和助手响应，再核对实际加载目录及扩展 ID。

如用户还要求实测，说明这会覆盖剪贴板。经同意后，在 X 的媒体上点击复制，看到「已复制」后在访达的临时文件夹按 **⌘V**，检查文件格式和内容。如需检查帖子截图，点击「更多」左侧的相机，由用户决定是否授权。看到「已复制帖子截图」后，在 Mac 的「预览」中按 **⌘N** 检查完整画面和底部互动栏。不要发到聊天窗口。未做这一步时，只报告安装和连接状态。
