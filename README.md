# X 媒体复制

在 Mac 上一键复制 X（Twitter）的完整帖子截图，或把图片、GIF 动图和 MP4 视频复制为文件。

**[下载 macOS 安装包 · v0.5.3 测试版](https://github.com/ninja0404/x-media-copy/releases/download/v0.5.3/X-Media-Copy-0.5.3-macOS.pkg)** · [版本说明与校验值](https://github.com/ninja0404/x-media-copy/releases/tag/v0.5.3) · [Agent 安装指南](INSTALL.md)

支持 macOS 13 及以上版本（Apple 芯片和 Intel）和 Google Chrome 140 及以上版本。一个 `.pkg` 内含 Mac 剪贴板助手和 Chrome 扩展，无需安装开发工具或 FFmpeg。

## 让 Agent 帮你安装

把下面整段复制给能操作你这台 Mac 的 Agent（例如 Codex）。不用提前下载文件或克隆仓库。

```text
请在我当前的 Mac 用户下安装「X 媒体复制」v0.5.3 测试版。
先阅读 https://raw.githubusercontent.com/ninja0404/x-media-copy/v0.5.3/INSTALL.md
按指南检查环境、下载并校验项目发布的 .pkg，说明未签名风险，等我确认后安装。
请在我使用的 Google Chrome 中加载扩展，核对版本和「已就绪」状态。
如果有一步必须由我操作，请告诉我具体怎么做，完成后继续验证。不要关闭系统安全保护或发送消息。
```

> **安装前请了解**　测试包尚未使用 Developer ID 签名，也未通过 [Apple 公证](https://support.apple.com/zh-cn/102445)，macOS 可能会阻止安装。只在信任来源时继续。扩展尚未上架 Chrome 网上应用店，首次安装需要在 Chrome 中启用开发者模式并加载扩展。

<details>
<summary>手动安装或更新（如果 Agent 已装好 .pkg，请从第 2 步继续）</summary>

1. 下载并核对[测试版安装包](https://github.com/ninja0404/x-media-copy/releases/tag/v0.5.3)后，双击 `X-Media-Copy-0.5.3-macOS.pkg`，按提示为当前用户安装。
2. 在 Chrome 地址栏打开 `chrome://extensions/`，启用「开发者模式」，点击[加载已解压的扩展程序](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)。
3. 在目录选择窗口按 **⌘⇧G**，粘贴 `~/Library/Application Support/X Media Copy/extension`，按回车，选择该文件夹。
4. 在 Chrome 工具栏的扩展菜单中打开「X 媒体复制」，确认显示 **v0.5.3** 和 **已就绪**，然后刷新已打开的 X 页面。

更新时安装新版 `.pkg`，在扩展管理页点「重新加载」并刷新 X。Chrome 会继续使用首次加载的目录。若最初加载的是源码目录，请先同步源码，避免重复加载。

</details>

## 使用

**复制帖子截图**　鼠标移到帖子上，点击右上角「更多」左边的相机，看到「已复制帖子截图」后按 **⌘V** 粘贴 PNG 图片。截图使用屏幕原生像素，保留当前的翻译、展开状态和主题。帖子只露出一部分时也会复制完整内容，页面保持原位。屏幕外的部分由扩展按帖子当前排版在本地绘制，自定义字体、圆角边缘和动态画面可能略有差异。截图期间请保持标签页在前台。

鼠标移到媒体上，点击右上角的复制图标，也可以按住 **⌥ Option** 单击媒体。页面顶部显示「已复制」后，到微信、飞书或访达按 **⌘V**。

多图推文会按每张图片的可见范围定位按钮。只露出一条窄边时，横滑展开图片或按住 **⌥** 单击即可复制。深色提示浮条跟随时间线居中，显示文件格式和大小，有可用画面时会显示圆形缩略图。

| 推文媒体 | 剪贴板里的文件 |
| --- | --- |
| 单图、多图 | 当前选中那一张，向 X 请求原尺寸，保留返回的文件内容 |
| 普通视频、回复和广告卡片中的视频 | 优先复制最高码率的完整 MP4，保留原文件内容 |
| 仅识别到 HLS 分片的点播视频 | 从播放清单选取最高码率的 H.264 视频及对应音轨，在本机重新封装成 MP4 |
| 原生 GIF 图片 | 保留原始文件和动画数据 |
| X 以 MP4 播放的 GIF | 按实际画面时间在本机生成循环 GIF，高帧率素材按每 50 毫秒选一帧，极短动图保留至少两帧，长边最多 640 像素 |

接收应用自行决定展示为预览、动图还是附件。X 可能已经对上传内容做过压缩或转码。

## 支持范围

- 在评论区和广告卡片里，部分视频需要先播放几秒才能获取清单。仅支持 X 媒体域名下有完整清单的未加密 fMP4 点播分片，支持 H.264 和单独的 AAC 音轨。直播、加密内容、第三方播放器和需要额外授权的媒体不在本版范围内。
- 单次下载上限为 512 MiB，下载超时为 5 分钟。普通 MP4 没有时长限制。转为 GIF 的视频需有至少两帧可解码画面，最长 60 秒。GIF 按百分之一秒记录时间，单帧至少显示 20 毫秒。找不到完整视频会提示失败，不会把封面或网页地址当作成功结果。
- 旧页面、页面结构变化或媒体地址过期都可能影响识别。可刷新推文详情页后再试。复制媒体文件过程中如果剪贴板有新内容，助手会取消本次写入。
- 若需排查聊天软件兼容性，在 Chrome 打开 [本地测试页](tests/paste.html) 并按 ⌘V。该页面只显示粘贴的文件名、类型和字节数，禁止网络连接。

## 数据和权限

- 首次点击相机时，Chrome 会请求可选的「所有网站」访问权限。这个权限范围较广，扩展仅在 X 和 Twitter 的帖子上调用 [Chrome 标签页截图接口](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-captureVisibleTab)。拒绝后仍可复制原媒体。截图在本机裁切，只有帖子范围的 PNG 写入剪贴板，不保存文件、不上传截图。为绘制屏幕外的内容，扩展可能从 X 的图片和表情 CDN 读取帖子已引用的图片，请求不携带凭据。
- 内容脚本用于 `x.com` 和 `twitter.com`。它观察网页自身加载的时间线、GraphQL 响应和播放器请求的 X 主播放清单地址，在标签页内存中匹配媒体标识、预览图和播放地址。私信和聊天路径禁用复制。
- 点击媒体复制图标后，扩展仅从 `pbs.twimg.com` 和 `video.twimg.com` 请求匹配的媒体文件。分片必须属于同一条视频，缺少或中断的音画轨道会取消复制。下载请求不携带凭据，不调用第三方解析服务。
- [Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) 将文件分块传给本机助手。Chrome 的网页剪贴板接口无法稳定写入聊天软件能直接粘贴的本地文件引用，因此这一步由助手完成。助手在检测连接或复制时由 Chrome 启动，不监听网络端口。只接受本项目的扩展 ID `fmofbpelabmkegjgoljnhmdnddapmcgm`。清单中的 [`key`](https://developer.chrome.com/docs/extensions/reference/manifest/key) 是固定开发版 ID 的公钥。
- 助手向 macOS 剪贴板写入本地文件。为支持稍后粘贴，文件保存在 `~/Library/Caches/local.x_media_copy/`。后续成功复制时清理创建超过 24 小时的旧缓存。删除缓存会使相应的文件粘贴失效。

## 开发和验证

Chrome 直接加载 `extension/`。`observe.js` 提取媒体字段，`media.js` 匹配并校验来源，`content.js` 负责选中媒体和计算可见范围，`controls.js` 渲染按钮和提示，`screenshot.js` 裁切可见画面并在本机绘制屏幕外的帖子内容，`hls.js` 解析清单并校验分片，`background.js` 下载和传输文件。`native/Clipboard.swift` 使用系统 AVFoundation 合成 MP4 和解码视频帧，使用 Image I/O 编码 GIF、AppKit 写入文件剪贴板。

在装有 Xcode 命令行工具的 Mac 上运行 `./install.command --package`，会将双架构测试包生成到 `dist/`。直接运行 `./install.command` 会同时安装到当前用户目录。修改扩展后重新加载并刷新 X，修改助手后重新构建安装。将来上架时需核对商店分配的扩展 ID，再用匹配的公钥构建助手安装包。

使用 Node.js 20 或更新版本在项目根目录运行以下命令。

```sh
npm ci
npm test
npx playwright install --no-shell chromium
npm run test:e2e
XMC_TEST_SCALE=1 npm run test:e2e
npm run test:package
```

端到端测试在 Mac 上编译测试版助手，使用 FFmpeg 和 ffprobe 生成无声素材并检查动画。这些命令仅供开发测试使用。测试使用独立浏览器配置、模拟 X 响应和独立命名的剪贴板。截图测试默认使用 2 倍像素密度，设置 `XMC_TEST_SCALE=1` 可验证 1 倍屏。测试预授予测试扩展截图权限，在写入系统剪贴板前拦截 PNG，检查截图范围、屏幕外互动栏、滚动事件和切换标签页时的取消行为。媒体测试检查浮条定位、轮播裁切、原文件字节、GIF 帧数、时长、循环和无效输入。真实 X 页面与接收应用的兼容性需要另行验证。

安装包测试会构建并解包 `.pkg`，使用临时用户目录检查助手注册、可执行文件架构、动态库来源和 Chrome 握手协议，不修改实际安装。

## 卸载

在 `chrome://extensions/` 移除扩展。访达中按 **⌘⇧G**，分别找到并移除以下项目。

- `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/local.x_media_copy.json`
- `~/Library/Application Support/X Media Copy/`
- `~/Library/Caches/local.x_media_copy/`（确认不再需要粘贴时）

开发者也可以运行 `./install.command --uninstall` 移除助手与 Chrome 注册文件。它保留扩展目录和媒体缓存。
