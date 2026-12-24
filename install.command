#!/bin/zsh
set -euo pipefail
cd "$(dirname "$0")"
umask 077

support="$HOME/Library/Application Support"
app="$support/X Media Copy"
binary="$app/clipboard"
hosts="$support/Google/Chrome/NativeMessagingHosts"
manifest="$hosts/local.x_media_copy.json"

if [[ "$#" == 1 && "$1" == "--uninstall" ]]; then
  rm -f "$manifest" "$binary"
  if [[ -d "$app" ]]; then rmdir "$app"; fi
  echo "已移除 Mac 助手，请在 chrome://extensions 中移除扩展。"
  exit 0
fi
if [[ "$#" != 0 ]]; then echo "用法：./install.command [--uninstall]" >&2; exit 2; fi

if [[ ! -x /opt/homebrew/bin/ffmpeg && ! -x /usr/local/bin/ffmpeg ]]; then
  echo "请先安装 FFmpeg。使用 Homebrew 时可运行 brew install ffmpeg。" >&2
  exit 1
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
key=$(plutil -extract key raw -o - extension/manifest.json)
id=$(printf '%s' "$key" | /usr/bin/base64 -D | shasum -a 256 | cut -c1-32 | tr '0-9a-f' 'a-p')
[[ "$id" =~ '^[a-p]{32}$' ]]

echo "正在编译 X 媒体复制助手…"
xcrun swiftc -O -parse-as-library native/Clipboard.swift -o "$work/clipboard"
config="$work/host.json"
plutil -create xml1 "$config"
plutil -insert name -string "local.x_media_copy" "$config"
plutil -insert description -string "X Media Copy for macOS" "$config"
plutil -insert type -string "stdio" "$config"
plutil -insert path -string "$binary" "$config"
plutil -insert allowed_origins -json '[]' "$config"
plutil -insert allowed_origins.0 -string "chrome-extension://$id/" "$config"
plutil -convert json "$config"

mkdir -p "$app" "$hosts"
install -m 700 "$work/clipboard" "$binary"
install -m 600 "$config" "$manifest"
printf '已安装 Mac 助手，扩展 ID 为 %s\n在 chrome://extensions 中加载以下目录\n%s/extension\n' "$id" "$PWD"
