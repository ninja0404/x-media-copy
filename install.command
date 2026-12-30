#!/bin/zsh -f
set -euo pipefail
cd "${0:A:h}"

support="$HOME/Library/Application Support"
app="$support/X Media Copy"
if [[ $# == 1 && $1 == --uninstall ]]; then
  rm -f "$support/Google/Chrome/NativeMessagingHosts/local.x_media_copy.json" "$app/clipboard"
  if [[ -d "$app/extension" ]]; then
    echo "请在 Chrome 中移除扩展后，在访达中移除 $app/extension。"
  elif [[ -d "$app" ]]; then
    rmdir "$app"
  fi
  echo "已移除 Mac 助手。"
  exit 0
fi
if [[ $# -gt 1 || ( $# == 1 && $1 != --package ) ]]; then
  echo "用法：./install.command [--package | --uninstall]" >&2
  exit 2
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
root="$work/payload"
mkdir -p "$root/extension/icons" "$work/scripts" dist
version=$(plutil -extract version raw -o - extension/manifest.json)
key=$(plutil -extract key raw -o - extension/manifest.json)
id=$(printf '%s' "$key" | /usr/bin/base64 -D | shasum -a 256 | cut -c1-32 | tr '0-9a-f' 'a-p')
[[ "$id" =~ '^[a-p]{32}$' ]]
package="$PWD/dist/X-Media-Copy-$version-macOS.pkg"

for arch in arm64 x86_64; do
  xcrun swiftc -O -parse-as-library -target "$arch-apple-macosx13.0" native/Clipboard.swift -o "$work/$arch"
done
xcrun lipo -create "$work/arm64" "$work/x86_64" -output "$root/clipboard"
codesign --force --sign - --options runtime --identifier local.x-media-copy "$root/clipboard"
codesign --verify --strict --all-architectures "$root/clipboard"
install -m 644 extension/manifest.json extension/*.js extension/popup.html "$root/extension/"
install -m 644 extension/icons/*.png "$root/extension/icons/"
install -m 755 installer/postinstall "$work/scripts/postinstall"
cat >"$work/scripts/host.json" <<JSON
{
  "name": "local.x_media_copy",
  "description": "X Media Copy for macOS",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$id/"]
}
JSON

pkgbuild --root "$root" --scripts "$work/scripts" --identifier local.x-media-copy \
  --version "$version" --install-location "/Library/Application Support/X Media Copy" "$work/raw.pkg"
mkdir "$work/component"
(
  cd "$work/component"
  /usr/bin/xar -xf "$work/raw.pkg"
  /usr/bin/tar --format odc --no-mac-metadata --uid 0 --gid 0 -czf Scripts -C "$work/scripts" .
  /usr/bin/xar -cf "$work/component.pkg" --distribution --compression none --toc-cksum sha256 --file-cksum sha256 \
    Bom PackageInfo Payload Scripts
)
productbuild --distribution installer/Distribution.xml --package-path "$work" \
  --resources installer/resources "$work/product.pkg"
mv "$work/product.pkg" "$package"
echo "已生成本地测试包（未经 Developer ID 签名和公证）"
echo "$package"

if [[ $# == 0 ]]; then
  /usr/sbin/installer -pkg "$package" -target CurrentUserHomeDirectory
  printf '扩展 ID 为 %s\n在 chrome://extensions/ 中加载以下目录\n%s/extension\n' "$id" "$PWD"
fi
