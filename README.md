# X 媒体复制

在 macOS 的 Google Chrome 中把 X 推文里的媒体复制为文件。鼠标移到图片、GIF 或视频上，点击右上角的复制图标。也可以按住 **⌥ Option** 单击媒体。页面顶部显示「已复制」后，到微信、飞书或访达按 **⌘V**。

多图推文会按每张图片的可见范围定位按钮。只露出一条窄边时，横滑展开图片或按住 **⌥** 单击即可复制。深色提示浮条跟随时间线居中，显示文件格式和大小，有可用画面时会显示圆形缩略图。

| 推文媒体 | 剪贴板里的文件 |
| --- | --- |
| 单图、多图 | 当前选中那一张，向 X 请求原尺寸，保留返回的文件内容 |
| 普通视频、回复和广告卡片中的视频 | 优先复制最高码率的完整 MP4，保留原文件内容 |
| 仅识别到 HLS 分片的点播视频 | 从播放清单选取最高码率的 H.264 视频及对应音轨，在本机重新封装成 MP4 |
| 原生 GIF 图片 | 保留原始文件和动画数据 |
| X 以 MP4 播放的 GIF | 按实际画面时间在本机生成循环 GIF，高帧率素材按每 50 毫秒选一帧，极短动图保留至少两帧，长边最多 640 像素 |

接收应用自行决定展示为预览、动图还是附件。X 可能已经对上传内容做过压缩或转码。

## 安装

适用于 macOS 13 及以上版本的 Apple 芯片和 Intel Mac，需 Google Chrome 140 或更新版本。安装包包含预编译的本机助手和 Chrome 扩展文件。用户无需安装 Xcode、Swift 编译器、Homebrew、FFmpeg、ffprobe 或 Node.js。

当前是本地测试包，尚未使用 Developer ID 签名或通过 [Apple 公证](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)，也未上架 Chrome 网上应用店。通过网络接收的安装包可能被 macOS 拦截。请勿关闭系统安全保护。

1. 双击 `X-Media-Copy-0.4.0-macOS.pkg`，按提示为当前用户安装。
2. 在 Chrome 地址栏打开 `chrome://extensions/`，启用开发者模式，点击[加载已解压的扩展程序](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)。
3. 在目录选择窗口按 **⌘⇧G**，粘贴 `~/Library/Application Support/X Media Copy/extension`，回车后选择该文件夹。
4. 刷新 X 页面。点击浏览器工具栏的扩展图标，看到「已就绪」即可使用。

更新时运行新版安装包，然后在扩展管理页点「重新加载」并刷新 X。点击工具栏的扩展图标，核对版本号和助手状态。Chrome 会继续使用首次加载时选择的文件夹。开发者若从源码目录加载，请同步源码后重新加载，无需添加第二份扩展。

## 支持范围

- 在评论区和广告卡片里，部分视频需要先播放几秒才能获取清单。仅支持 X 媒体域名下有完整清单的未加密 fMP4 点播分片，支持 H.264 和单独的 AAC 音轨。直播、加密内容、第三方播放器和需要额外授权的媒体不在本版范围内。
- 单次下载上限为 512 MiB，下载超时为 5 分钟。普通 MP4 没有时长限制。转为 GIF 的视频需有至少两帧可解码画面，最长 60 秒。GIF 按百分之一秒记录时间，单帧至少显示 20 毫秒。找不到完整视频会提示失败，不会把封面或网页地址当作成功结果。
- 旧页面、页面结构变化或媒体地址过期都可能影响识别。可刷新推文详情页后再试。复制过程中如果剪贴板有新内容，助手会取消本次写入。
- 若需排查聊天软件兼容性，在 Chrome 打开 [本地测试页](tests/paste.html) 并按 ⌘V。该页面只显示粘贴的文件名、类型和字节数，禁止网络连接。

## 数据和权限

- 内容脚本用于 `x.com` 和 `twitter.com`。它观察网页自身加载的时间线、GraphQL 响应和播放器请求的 X 主播放清单地址，在标签页内存中匹配媒体标识、预览图和播放地址。私信和聊天路径禁用复制。
- 点击复制后，扩展仅从 `pbs.twimg.com` 和 `video.twimg.com` 请求匹配的媒体文件。分片必须属于同一条视频，缺少或中断的音画轨道会取消复制。下载请求不携带凭据，不调用第三方解析服务。
- [Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) 将文件分块传给本机助手。Chrome 的网页剪贴板接口无法稳定写入聊天软件能直接粘贴的本地文件引用，因此这一步由助手完成。助手在检测连接或复制时由 Chrome 启动，不监听网络端口。只接受本项目的扩展 ID `fmofbpelabmkegjgoljnhmdnddapmcgm`。清单中的 [`key`](https://developer.chrome.com/docs/extensions/reference/manifest/key) 是固定开发版 ID 的公钥。
- 助手向 macOS 剪贴板写入本地文件。为支持稍后粘贴，文件保存在 `~/Library/Caches/local.x_media_copy/`。后续成功复制时清理创建超过 24 小时的旧缓存。删除缓存会使相应的文件粘贴失效。

## 开发和验证

Chrome 直接加载 `extension/`。`observe.js` 提取媒体字段，`media.js` 匹配并校验来源，`content.js` 负责选中媒体和计算可见范围，`controls.js` 渲染按钮和提示，`hls.js` 解析清单并校验分片，`background.js` 下载和传输文件。`native/Clipboard.swift` 使用系统 AVFoundation 合成 MP4 和解码视频帧，使用 Image I/O 编码 GIF、AppKit 写入文件剪贴板。

在装有 Xcode 命令行工具的 Mac 上运行 `./install.command --package`，会将双架构测试包生成到 `dist/`。直接运行 `./install.command` 会同时安装到当前用户目录。修改扩展后重新加载并刷新 X，修改助手后重新构建安装。将来上架时需核对商店分配的扩展 ID，再用匹配的公钥构建助手安装包。

使用 Node.js 20 或更新版本在项目根目录运行以下命令。

```sh
npm ci
npm test
npx playwright install --no-shell chromium
npm run test:e2e
npm run test:package
```

端到端测试在 Mac 上编译测试版助手，使用 FFmpeg 和 ffprobe 生成无声素材并检查动画。这些命令仅供开发测试使用。测试使用独立浏览器配置、模拟 X 响应和独立命名的剪贴板，检查浮条定位、轮播裁切、原文件字节、GIF 帧数、时长、循环和无效输入。真实 X 页面与接收应用的兼容性需要另行验证。

安装包测试会构建并解包 `.pkg`，使用临时用户目录检查助手注册、可执行文件架构、动态库来源和 Chrome 握手协议，不修改实际安装。

## 卸载

在 `chrome://extensions/` 移除扩展。访达中按 **⌘⇧G**，分别找到并移除以下项目。

- `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/local.x_media_copy.json`
- `~/Library/Application Support/X Media Copy/`
- `~/Library/Caches/local.x_media_copy/`（确认不再需要粘贴时）

开发者也可以运行 `./install.command --uninstall` 移除助手与 Chrome 注册文件。它保留扩展目录和媒体缓存。
