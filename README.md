# X 媒体复制

在 macOS 的 Google Chrome 中把 X 推文里的媒体复制为文件。鼠标移到图片、GIF 或视频上，点击右上角的复制图标。也可以按住 **⌥ Option** 单击媒体。页面顶部显示「已复制」后，到微信、飞书或访达按 **⌘V**。

多图推文会按每张图片的可见范围定位按钮。只露出一条窄边时，横滑展开图片或按住 **⌥** 单击即可复制。

| 推文媒体 | 剪贴板里的文件 |
| --- | --- |
| 单图、多图 | 当前选中那一张，向 X 请求原尺寸，保留返回的文件内容 |
| 普通视频 | X 提供的完整 MP4 中码率最高的版本，保留音视频数据 |
| X 以 MP4 播放的 GIF | 在本机转为无限循环的 GIF，保留时长，20 帧/秒，长边最多 640 像素 |

接收应用自行决定展示为预览、动图还是附件。X 可能已经对上传内容做过压缩或转码。

## 安装

需要 macOS、Chrome 140 或更新版本、带 Swift 编译器的 Xcode 命令行工具，以及 Homebrew 安装的 FFmpeg。安装和使用扩展无需 Node.js。

1. 如果尚未安装编译器，先运行 `xcode-select --install`。缺少 FFmpeg 时运行 `brew install ffmpeg`。
2. 在项目根目录运行 `./install.command`，为当前 macOS 用户安装助手。
3. 在 Chrome 地址栏打开 `chrome://extensions/`，启用开发者模式，选择[加载已解压的扩展程序](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)，选择本仓库下的 `extension` 目录。
4. 刷新已打开的 X 页面。点击浏览器工具栏的扩展图标，可以查看助手的连接状态。

请保留加载时所选的目录。更新扩展源码后，在扩展管理页重新加载，再刷新 X。更新 Swift 源码后重新运行安装脚本。

## 支持范围

- 适用于 X 推文中的图片和视频。直播、仅有 HLS 分片的视频和需要额外授权的媒体不在本版范围内。
- 单次下载上限为 512 MiB，下载超时为 5 分钟。GIF 输入最长为 60 秒。找不到完整视频会提示失败，不会把封面或网页地址当作成功结果。
- 旧页面、页面结构变化或媒体地址过期都可能影响识别。可刷新推文详情页后再试。复制过程中如果剪贴板有新内容，助手会取消本次写入。
- 若需排查聊天软件兼容性，在 Chrome 打开 [本地测试页](tests/paste.html) 并按 ⌘V。该页面只显示粘贴的文件名、类型和字节数，禁止网络连接。

## 数据和权限

- 内容脚本用于 `x.com` 和 `twitter.com`。它观察网页自身加载的时间线和 GraphQL 响应，在标签页内存中匹配媒体标识、预览图和播放地址。私信和聊天路径禁用复制。
- 点击复制后，扩展仅从 `pbs.twimg.com` 和 `video.twimg.com` 请求匹配的媒体文件。下载请求不携带凭据，不调用第三方解析服务。
- [Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) 将文件分块传给本机助手。助手在检测连接或复制时由 Chrome 启动，不监听网络端口。只接受本项目的扩展 ID `fmofbpelabmkegjgoljnhmdnddapmcgm`。清单中的 `key` 是固定开发版 ID 的公钥。
- 助手向 macOS 剪贴板写入本地文件。为支持稍后粘贴，文件保存在 `~/Library/Caches/local.x_media_copy/`。后续成功复制时清理创建超过 24 小时的旧缓存。删除缓存会使相应的文件粘贴失效。

## 开发和验证

Chrome 直接加载 `extension/`，没有打包步骤。`observe.js` 提取媒体字段，`media.js` 匹配并校验来源，`content.js` 负责选中媒体和计算可见范围，`controls.js` 渲染按钮和提示，`background.js` 下载和传输文件。`native/Clipboard.swift` 负责文件校验、GIF 转换和写入系统剪贴板。

使用 Node.js 20 或更新版本在项目根目录运行以下命令。

```sh
npm ci
npm test
npx playwright install --no-shell chromium
npm run test:e2e
```

端到端测试需要 macOS、Swift、FFmpeg 和 ffprobe。它使用独立浏览器配置、模拟 X 响应、本机生成的无声素材和独立命名的剪贴板，检查原文件字节、GIF 动画、无效输入和点击行为。真实 X 页面与接收应用的兼容性需要另行验证。

## 卸载

在 `chrome://extensions/` 移除扩展，然后在项目根目录运行 `./install.command --uninstall`。脚本移除助手与 Chrome 注册文件，保留媒体缓存。若不再需要粘贴，可在访达中删除 `~/Library/Caches/local.x_media_copy/`。
