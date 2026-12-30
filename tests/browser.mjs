import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const scale = Number(process.env.XMC_TEST_SCALE || 2);
const dir = mkdtempSync(join(tmpdir(), "xmc-"));
const cache = join(dir, "clipboard");
// Keep the native capture API, pre-grant its permission and isolate the system clipboard.
const extension = join(dir, "extension");
cpSync(resolve("extension"), extension, { recursive: true });
const manifest = JSON.parse(readFileSync(join(extension, "manifest.json")));
assert.deepEqual(manifest.optional_host_permissions, ["<all_urls>"]);
manifest.host_permissions.push(...manifest.optional_host_permissions);
delete manifest.optional_host_permissions;
manifest.content_scripts[0].js.unshift("test-clipboard.js");
writeFileSync(join(extension, "manifest.json"), JSON.stringify(manifest));
writeFileSync(join(extension, "test-clipboard.js"), `
  navigator.clipboard.write = async ([item]) => {
    const blob = await item.getType("image/png");
    document.body.dataset.screenshot = (await blob.bytes()).toBase64();
  };
`);
const profile = join(dir, "profile");
const host = join(profile, "NativeMessagingHosts");
const id = "fmofbpelabmkegjgoljnhmdnddapmcgm";
const helper = join(dir, "clipboard-test");
const cdn = "https://video.twimg.com/";
const pbs = "https://pbs.twimg.com/";
const poster = pbs + "amplify_video_thumb/42/img/clip.jpg";
const movie = cdn + "amplify_video/42/vid/avc1/1280x720/sample.mp4?tag=12";
const cardId = "9007199254740993";
const cardPoster = pbs + "amplify_video_thumb/" + cardId + "/img/card.jpg";
const cardMovie = cdn + "amplify_video/" + cardId + "/vid/avc1/1280x720/card.mp4?tag=17";
const gifURL = name => cdn + "tweet_video/" + name + ".mp4";
const originalGif = pbs + "media/Original?format=gif&name=orig";
const sources = new Map();
const requests = [];
const errors = [];
let context;

function fixture(file, spec, ...args) {
  const path = join(dir, file);
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", spec, "-an", ...args, path]);
  return readFileSync(path);
}

function websiteCard(encoded) {
  return { card: { legacy: { binding_values: [
    { key: "unified_card", value: { type: "STRING", string_value: encoded } }
  ] } } };
}

function streamFixture() {
  const root = cdn + "amplify_video/910/";
  const master = root + "pl/ad.m3u8?tag=29";
  const parts = new Map();
  function split(type, codec, format, source, encoder) {
    const path = join(dir, type + ".mp4");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", source, "-t", "6", "-c", encoder,
      "-movflags", "empty_moov+default_base_moof", "-frag_duration", "3000000", path]);
    const data = readFileSync(path);
    const first = data.indexOf("moof") - 4;
    const second = data.indexOf("moof", first + 8) - 4;
    assert.ok(first > 0 && second > first);
    const mdhd = data.indexOf("mdhd");
    assert.ok(mdhd > 0 && data[mdhd + 4] === 0);
    data.writeUInt32BE(6 * data.readUInt32BE(mdhd + 16), mdhd + 20);
    const prefix = root + type + "/" + codec + "/";
    const init = prefix + "0/0/" + format + "/init.mp4";
    const one = prefix + "0/3000/" + format + "/first.m4s";
    const two = prefix + "3000/6000/" + format + "/second.m4s";
    const playlist = root + "pl/" + codec + "/" + format + "/playlist.m3u8";
    parts.set(playlist, ["#EXTM3U", "#EXT-X-PLAYLIST-TYPE:VOD", '#EXT-X-MAP:URI="' + init + '"',
      "#EXTINF:3,", one, "#EXTINF:3,", two, "#EXT-X-ENDLIST"].join("\n"));
    parts.set(init, data.subarray(0, first));
    parts.set(one, data.subarray(first, second));
    parts.set(two, data.subarray(second));
    return playlist;
  }
  const video = split("vid", "avc1", "480x270", "testsrc2=size=480x270:rate=24", "libx264");
  const audio = split("aud", "mp4a", "128000", "anullsrc=r=48000:cl=stereo", "aac");
  parts.set(master, ["#EXTM3U", '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="sound",URI="' + audio + '"',
    '#EXT-X-STREAM-INF:BANDWIDTH=1000000,CODECS="mp4a.40.2,avc1.4d4015",AUDIO="sound"', video].join("\n"));
  return { master, parts };
}

function packetHashes(file, stream) {
  const data = execFileSync("ffprobe", ["-v", "error", "-select_streams", stream, "-show_packets",
    "-show_data_hash", "sha256", "-show_entries", "packet=data_hash", "-of", "json", file]);
  return JSON.parse(data).packets.map(packet => packet.data_hash);
}

function result(file) {
  for (const name of readdirSync(cache)) {
    const path = join(cache, name, file);
    if (existsSync(path)) return path;
  }
}

async function carousel(page) {
  const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const hitsCopy = (x, y) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.localName === "x-media-copy", [x, y]);
  const rail = page.locator("#rail");
  await page.mouse.move(990, 512);
  await paint();
  const outside = await page.evaluate(() => {
    const right = document.querySelector("#rail").getBoundingClientRect().right;
    for (let x = right; x < innerWidth; x++) {
      if (document.elementFromPoint(x, 407)?.localName === "x-media-copy") return x;
    }
    return null;
  });
  assert.equal(outside, null, "复制按钮越过轮播右边界 1051px，侵入侧栏");
  assert.ok(await hitsCopy(1025, 407), "露出一部分的右图也可复制");
  await page.mouse.move(955, 512);
  await page.locator("#clip").evaluate(el => { el.style.width = "522px"; });
  await paint();
  assert.ok(!await hitsCopy(1025, 407) && !await hitsCopy(949, 407), "可见宽度放不下按钮时不显示");
  await page.locator("#clip").evaluate(el => { el.style.width = ""; });
  await paint();
  assert.ok(await hitsCopy(1025, 407), "轮播加宽后重新定位");
  await page.evaluate(() => window.scrollTo(0, 100));
  await paint();
  assert.ok(await hitsCopy(1025, 307) && !await hitsCopy(1025, 407), "纵向滚动后按钮随图移动");
  await page.evaluate(() => window.scrollTo(0, 0));
  await paint();
  await page.mouse.move(810, 512);
  await paint();
  assert.ok(await hitsCopy(904, 407), "第一张图的按钮应贴合自身右边缘");
  await rail.evaluate(el => { el.scrollLeft = 315; });
  await paint();
  assert.ok(await hitsCopy(1007, 407), "横滑后跟随鼠标下的第二张图");
  await page.mouse.click(1007, 407);
  await page.mouse.move(1100, 512);
  await paint();
  assert.ok(!await hitsCopy(1007, 407), "移出轮播后隐藏按钮且不遮挡图片");
}

async function syncWindow(page) {
  const session = await page.context().newCDPSession(page);
  const { windowId } = await session.send("Browser.getWindowForTarget");
  await session.send("Browser.setContentsSize", { windowId, ...page.viewportSize() });
  await session.detach();
}

async function reloadExtension(page) {
  const before = await page.evaluate(() => {
    window.savedFetch = window.fetch;
    window.savedOpen = XMLHttpRequest.prototype.open;
    window.savedControls = document.querySelector("x-media-copy");
    return scrollY;
  });
  const manager = await context.newPage();
  await manager.goto("chrome://extensions/");
  const devMode = manager.locator("#devMode");
  if (!await devMode.isChecked()) await devMode.click();
  const started = context.waitForEvent("serviceworker", { timeout: 5000 });
  await manager.locator("extensions-item#" + id + " #dev-reload-button").click({ timeout: 4000 });
  await started;
  await manager.close();
  await page.bringToFront();
  await syncWindow(page);
  await page.waitForFunction(() => window.savedControls?.isConnected === false, null, { timeout: 4000 });
  assert.equal(await page.evaluate(() => scrollY), before);
  assert.ok(await page.evaluate(() => window.fetch === savedFetch && XMLHttpRequest.prototype.open === savedOpen));
}

async function checkPostScreenshot(page, worker) {
  const photo = pbs + "media/First?format=jpg&name=small";
  await page.route("https://x.com/a/status/123", route => route.fulfill({
    contentType: "text/html",
    headers: { "Content-Security-Policy": "require-trusted-types-for 'script'; img-src 'self' data: https://pbs.twimg.com" },
    body: `<!doctype html><meta charset="UTF-8">
      <style>
        body { margin: 0; background: #15202b; color: white; font: 15px/20px system-ui }
        article[data-testid="tweet"], [role="article"] { box-sizing: border-box; width: min(600px, 100%); margin: auto; padding: 12px 16px }
        header { display: flex; justify-content: space-between; align-items: center }
        button { color: #aaa; width: 24px; height: 24px; background: none; border: none; padding: 0 }
        section { background: url("${photo}") center/cover; height: 300px; border-radius: 16px }
        img { opacity: 0; width: 100%; height: 100% }
        footer { display: flex; justify-content: space-between; align-items: center; width: 534px; max-width: 100%; margin: 0 -8px }
        footer div { flex: 1 }
        footer button { display: inline-flex; align-items: center; gap: 4px; width: auto; height: 36px; padding: 0 9px; font-variant-numeric: tabular-nums }
        footer svg { display: block; width: 18px; height: 18px; fill: currentColor }
      </style>
      <svg style="display:none">
        <symbol id="badge" viewBox="0 0 24 24"><path d="M2 2h20v16H9l-5 4v-4H2Z"/></symbol>
        <symbol id="lines" viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v4H4Z"/><path fill="currentColor" d="M4 16h16v4H4Z"/></symbol>
      </svg>
      <article data-testid="tweet">
        <header><b>示例作者 <a style="color:#8899aa" href="/a/status/123"><time>10 小时</time></a></b>
        <button data-testid="caret">•••</button></header>
        <p>这是已翻译的帖子。<span style="color:#1d9bf0">显示原文</span></p>
        <section data-testid="tweetPhoto"><img src="${photo}"></section>
        <div style="height:560px;background:repeating-linear-gradient(#15202b 0 6px,#304355 6px 7px)">长帖正文</div>
        <footer>
          <div><button><svg viewBox="0 0 24 24"><use href="#badge"/></svg>12</button></div>
          <div><button><svg viewBox="0 0 24 24"><use href="#lines"/></svg>34</button></div>
          <div><button><svg viewBox="0 0 24 24"><use href="#badge"/></svg>567</button></div>
          <button><svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="6"/></svg></button>
          <button><svg viewBox="0 0 24 24"><use href="#badge"/></svg></button>
          <button><svg viewBox="0 0 24 24"><use href="#lines"/></svg></button>
        </footer>
      </article>
      <article data-testid="tweet" style="background:red">下一条</article>`
  }));
  await page.goto("https://x.com/a/status/123");
  const article = page.locator('article[data-testid="tweet"], [role="article"]').first();
  const camera = async () => {
    const menu = await page.locator('[data-testid="caret"]').boundingBox();
    return [menu.x + menu.width / 2 - 46, menu.y + menu.height / 2];
  };
  const hits = (x, y) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.localName === "x-media-copy", [x, y]);
  const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    await page.locator("p").hover();
    await paint();
    const [x, y] = await camera();
    assert.ok(await hits(x, y), "悬停帖子正文时显示相机");
    assert.ok(!await hits(x + 46, y), "相机不能遮挡更多菜单");
    await page.mouse.move(x, y);
    await paint();
    assert.ok(await hits(x, y), "移动至相机时保持可点击");
  }
  await syncWindow(page);
  const [x, y] = await camera();
  await page.mouse.move(10, 400);
  await paint();
  assert.ok(!await hits(x, y), "离开帖子后隐藏相机");
  await page.locator("img").hover();
  await paint();
  const box = await article.boundingBox();
  assert.ok(await hits(x, y) && await hits(box.x + box.width - 42, 116), "图片复制与帖子截图可同时使用");
  await worker.evaluate(() => {
    const request = chrome.permissions.request;
    chrome.permissions.request = async () => {
      chrome.permissions.request = request;
      return false;
    };
  });
  await page.mouse.click(x, y);
  await wait(200);
  assert.equal(await page.locator("body").getAttribute("data-screenshot"), null, "拒绝授权不能写剪贴板");
  await worker.evaluate(() => {
    const capture = chrome.tabs.captureVisibleTab;
    chrome.tabs.captureVisibleTab = async (...args) => {
      chrome.tabs.captureVisibleTab = capture;
      const png = await capture(...args);
      await chrome.tabs.create({ active: true, url: "about:blank" });
      return png;
    };
  });
  const switched = page.context().waitForEvent("page", { timeout: 4000 });
  await page.mouse.click(x, y);
  const other = await switched;
  await page.locator("x-media-copy[data-capturing]").waitFor({ state: "detached", timeout: 3000 });
  assert.equal(await page.locator("body").getAttribute("data-screenshot"), null, "切换标签后不能写剪贴板");
  await other.close();
  await page.bringToFront();
  await page.reload();
  await page.mouse.move(10, 400);

  function rgba(bytes) {
    return execFileSync("ffmpeg", ["-v", "error", "-i", "pipe:0", "-pix_fmt", "rgba", "-f", "rawvideo", "pipe:1"],
      { input: bytes, maxBuffer: 16 * 1024 * 1024 });
  }

  async function compareScreenshot() {
    const clip = await article.boundingBox();
    const scroll = await page.evaluate(() => scrollY);
    const reference = await page.screenshot({ fullPage: true, clip: { ...clip, y: clip.y + scroll } });
    await page.locator("p").hover();
    await paint();
    const cameraY = clip.y + y;
    assert.ok(await hits(x, cameraY), "新版和旧版帖子都应显示相机");
    await page.mouse.move(x, cameraY);
    await paint();
    const start = await page.evaluate(() => {
      window.captureScrolls = [];
      window.addEventListener("scroll", () => window.captureScrolls.push(scrollY), true);
      return scrollY;
    });
    await page.mouse.click(x, cameraY);
    await page.waitForSelector("body[data-screenshot]", { timeout: 5000 });
    await paint();
    assert.deepEqual(await page.evaluate(() => window.captureScrolls), [], "截图期间页面不能发生滚动");
    assert.equal(await page.evaluate(() => scrollY), start);
    const data = Buffer.from(await page.locator("body").getAttribute("data-screenshot"), "base64");
    assert.deepEqual([data.readUInt32BE(16), data.readUInt32BE(20)], [clip.width * scale, clip.height * scale]);
    const actual = rgba(data);
    const expected = rgba(reference);
    const visibleBytes = Math.min(clip.height, page.viewportSize().height - clip.y) * clip.width * 4 * scale ** 2;
    assert.equal(actual.length, expected.length);
    assert.equal(Buffer.compare(actual.subarray(0, visibleBytes), expected.subarray(0, visibleBytes)), 0);
    // Chrome rasterizes antialiased edges slightly differently inside foreignObject.
    const footer = actual.length - 48 * clip.width * 4 * scale ** 2;
    let edgeDifferences = 0;
    for (let i = visibleBytes; i < actual.length; i++) {
      const delta = Math.abs(actual[i] - expected[i]);
      if (delta > 2) edgeDifferences++;
      if (delta > (i >= footer ? 2 : 10)) assert.fail("截图像素不符，通道偏差 " + delta + "，位置 " + i);
    }
    assert.ok(edgeDifferences <= 40, "屏幕外图片的圆角以外不应出现明显偏差");
  }

  await compareScreenshot();
  await page.reload();
  await page.mouse.move(10, 400);
  await page.evaluate(() => {
    document.body.style.paddingTop = "800px";
    const photo = document.querySelector("section img").cloneNode();
    photo.style.cssText = "display:block;opacity:1;object-fit:cover;max-height:140px;border-radius:12px";
    document.querySelector("article div").append(photo);
    window.scrollTo(0, 200);
  });
  await paint();
  await page.locator("p").hover();
  await paint();
  await reloadExtension(page);
  await page.mouse.move(10, 400);
  await compareScreenshot();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.reload();
  await page.mouse.move(10, 400);
  await page.evaluate(() => {
    const post = document.querySelector("article");
    const card = document.createElement("div");
    card.setAttribute("role", "article");
    card.dataset.href = "/a/status/123";
    post.replaceWith(card);
    card.append(post);
    post.removeAttribute("data-testid");
    post.setAttribute("role", "none");
    const more = post.querySelector("button");
    more.removeAttribute("data-testid");
    more.dataset.slot = "xds-menu-trigger";
    more.setAttribute("aria-haspopup", "menu");
    more.setAttribute("aria-label", "更多");
    document.body.style.background = "white";
    document.body.style.color = "black";
    document.querySelector("section").remove();
    document.querySelector("article div").remove();
  });
  await paint();
  await compareScreenshot();
  await page.evaluate(() => history.pushState(null, "", "/i/chat"));
  await page.mouse.move(x - 20, y);
  await paint();
  assert.ok(!await hits(x, y), "私信路径不显示相机");
  await page.setViewportSize({ width: 1440, height: 820 });
}

async function copied(file) {
  for (let n = 0; n < 100; n++) {
    if (result(file)) {
      await wait(200);
      if (result(file)) return result(file);
    }
    await wait(80);
  }
  assert.fail("没有生成 " + file + "，已请求 " + requests.join(", ") + "，错误 " + errors.join(", "));
}

async function checkToast(page) {
  await page.setContent(`
    <style>
      body { margin: 0 }
      main { width: min(600px, 100%); margin-left: max(0px, 50vw - 400px) }
      [role=tablist] { height: 56px }
      [role=status] { position: sticky; top: 72px; height: 0; text-align: center }
      button { height: 36px }
    </style>
    <main>
      <div role="tablist"></div>
      <div role="status" hidden><button>显示 35 条帖子</button></div>
      <img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='40'%3E%3Crect width='80' height='40' fill='red'/%3E%3C/svg%3E">
    </main>`);
  await page.addScriptTag({ path: join(extension, "controls.js") });
  const measure = () => page.evaluate(() => {
    const output = copyControls.button.getRootNode().querySelector("output");
    const box = output.getBoundingClientRect();
    const preview = output.querySelector("canvas");
    return {
      center: box.left + box.width / 2, top: box.top, height: box.height,
      color: getComputedStyle(output).color, background: getComputedStyle(output).backgroundColor,
      preview: preview.getBoundingClientRect().width, previewX: preview.getBoundingClientRect().left
    };
  });
  await page.evaluate(() => {
    copyControls.notify({ node: document.querySelector("img"), media: { url: "sample" } }, "ok", "已复制 PNG", "2 KB");
  });
  await wait(250);
  const light = await measure();
  assert.equal(light.previewX, Math.round(light.previewX), "缩略图边缘应落在整数坐标上");
  assert.ok(Math.abs(light.center - 620) <= 0.5, "提示应跟随时间线中心");
  assert.equal(light.top, 72);
  assert.equal(light.height, 36);
  assert.equal(light.preview, 24);
  assert.equal(light.color, "rgb(255, 255, 255)");
  assert.equal(light.background, "rgba(16, 20, 26, 0.86)");
  await page.evaluate(() => {
    document.documentElement.style.colorScheme = "dark";
    document.querySelector("[role=status]").hidden = false;
  });
  await page.setViewportSize({ width: 375, height: 720 });
  await wait(250);
  const dark = await measure();
  assert.equal(dark.previewX, Math.round(dark.previewX));
  assert.ok(Math.abs(dark.center - 187.5) <= 0.5);
  assert.ok(dark.top >= 116 && dark.top < 130, "提示需避开 X 的新帖浮条");
  assert.equal(dark.color, light.color);
  assert.equal(dark.background, light.background);
  await page.setViewportSize({ width: 1440, height: 820 });
}

function checkRejection(messages) {
  const input = Buffer.concat(messages.flatMap(message => {
    const data = Buffer.from(JSON.stringify(message));
    const header = Buffer.alloc(4);
    header.writeUInt32LE(data.length);
    return [header, data];
  }));
  let bytes = execFileSync(helper, { input, env: { ...process.env, XMC_TEST_DIR: cache } });
  const replies = [];
  while (bytes.length) {
    const end = bytes.readUInt32LE() + 4;
    replies.push(JSON.parse(bytes.subarray(4, end)));
    bytes = bytes.subarray(end);
  }
  assert.equal(replies.at(-1)?.ok, false);
  assert.deepEqual(readdirSync(cache), []);
}

try {
  mkdirSync(cache);
  mkdirSync(host, { recursive: true });
  execFileSync("swiftc", ["-parse-as-library", "-D", "TESTING", "native/Clipboard.swift", "-o", helper]);
  checkRejection([{ action: "begin", kind: "photo", id: "../invalid" }]);
  const begin = { action: "begin", kind: "photo", id: "invalid" };
  const invalid = Buffer.from("<html>login</html>");
  const chunk = { action: "chunk", data: invalid.toString("base64") };
  checkRejection([begin, chunk, { action: "finish", size: invalid.length }]);
  checkRejection([begin, chunk, { action: "finish", size: invalid.length + 1 }]);
  checkRejection([{ ...begin, kind: "video" }, chunk, { action: "finish", size: invalid.length }]);
  writeFileSync(join(host, "local.x_media_copy.json"), JSON.stringify({
    name: "local.x_media_copy", description: "Test", path: helper, type: "stdio",
    allowed_origins: ["chrome-extension://" + id + "/"]
  }));
  const png = fixture("sample.png", "color=c=teal:s=400x300", "-frames:v", "1");
  const jpg = fixture("sample.jpg", "color=c=coral:s=400x300", "-frames:v", "1");
  const stream = streamFixture();
  const mp4 = fixture("movie.mp4", "testsrc2=size=1280x720:rate=24:duration=3", "-c:v", "libx264", "-crf", "17");
  const animations = [
    { name: "animation", width: 320, height: 180, rate: 20, frames: 32, duration: 1.6 },
    { name: "slow", width: 240, height: 240, rate: 15, frames: 46, duration: 3.07,
      options: ["-profile:v", "main", "-video_track_timescale", "100"] },
    { name: "short", width: 240, height: 180, rate: 50, frames: 2, duration: 0.04 },
    { name: "varied", width: 160, height: 120, rate: 10, frames: 8, duration: 1.4,
      options: ["-vf", "setpts='if(lt(N,4),N,N*3-8)'", "-fps_mode", "vfr", "-bf", "0", "-video_track_timescale", "100"] }
  ];
  const original = fixture("original.gif", "testsrc2=size=112x96:rate=6", "-frames:v", "8", "-loop", "0");
  assert.ok(mp4.length > 2 * 384 * 1024);
  sources.set(pbs + "media/First?format=jpg&name=orig", jpg);
  sources.set(pbs + "media/Second?format=png&name=orig", png);
  sources.set(movie, mp4);
  const cardVideo = fixture("card.mp4", "testsrc2=size=160x90:rate=2:duration=61", "-c:v", "libx264");
  sources.set(cardMovie, cardVideo);
  for (const { name, width, height, rate, frames, options = [] } of animations) {
    sources.set(gifURL(name), fixture(name + ".mp4", `testsrc2=size=${width}x${height}:rate=${rate}`,
      "-frames:v", String(frames), "-c:v", "libx264", ...options));
  }
  sources.set(originalGif, original);
  sources.set(pbs + "media/Right?format=png&name=orig", png);
  const html = [
    '<style>body{margin:20px}article{display:grid;grid-template-columns:240px 240px;gap:4px}div{position:relative}video,img{display:block;object-fit:cover;width:240px;height:168px;border-radius:12px}aside{position:absolute;inset:0}</style>',
    '<article>',
    '<a data-testid="tweetPhoto" href="/a/status/1/photo/1"><img src="' + pbs + 'media/First?format=jpg&name=small"></a>',
    '<a href="/a/status/1/photo/6"><img src="' + pbs + 'media/Second?format=webp&name=small"></a>',
    '<div role="group" aria-label="视频"><video poster="' + pbs + 'amplify_video_thumb/42/img/clip?format=webp&name=medium"></video><aside></aside></div>',
    ...animations.map(({ name }) => `<div data-testid="videoPlayer"><video poster="${pbs}tweet_video_thumb/${name}.jpg"></video></div>`),
    '<a href="/a/status/3/photo/1"><img src="' + pbs + 'media/Original.gif"></a>',
    '</article>',
    '<article><div><video id="card" poster="' + cardPoster + '" src="blob:https://x.com/player" preload="none"></video>',
    '<a href="https://example.org/" style="position:absolute;inset:0">了解更多</a></div></article>',
    '<style>body{min-height:1100px}#clip{position:absolute;left:453px;top:380px;width:598px;overflow:clip}#rail{display:flex;overflow:auto hidden;gap:4px;padding:0 64px;scrollbar-width:none}#rail a{flex:none;overflow:hidden;border:1px solid silver;border-radius:12px}#rail img{width:412px;height:350px}</style>',
    '<div id="clip"><div id="rail">',
    '<a href="/a/status/2/photo/1"><img src="' + pbs + 'media/Left?format=jpg&name=small"></a>',
    '<a href="/a/status/2/photo/2"><img src="' + pbs + 'media/Right?format=png&name=small"></a>',
    '</div></div><script>',
    'fetch("/i/api/graphql/demo/HomeTimeline").then(r=>r.json()).then(()=>document.body.dataset.ready="true");',
    'const xhr=new XMLHttpRequest();xhr.open("GET","/i/api/graphql/demo/TweetDetail");xhr.send();',
    '</script>'
  ].join("");
  context = await chromium.launchPersistentContext(profile, {
    channel: "chromium", headless: true, deviceScaleFactor: scale, viewport: { width: 1440, height: 820 },
    env: { ...process.env, XMC_TEST_DIR: cache, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
    args: ["--force-device-scale-factor=" + scale, "--disable-extensions-except=" + extension, "--load-extension=" + extension]
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 8000 });
  assert.equal(worker.url(), "chrome-extension://" + id + "/background.js");
  await context.route(/^https?:/, route => {
    const url = route.request().url();
    if (url === "https://x.com/a/status/9") return route.fulfill({ contentType: "text/html", body: [
      '<article><div data-testid="videoPlayer"><video width="480" height="270" preload="none" src="blob:https://x.com/demo"',
      ' poster="' + pbs + 'amplify_video_thumb/910/img/ad.jpg"></video></div></article>',
      '<script>fetch("' + stream.master + '",{mode:"no-cors"}).then(()=>document.body.dataset.ready="true")</script>'
    ].join("") });
    if (stream.parts.has(url)) {
      const body = stream.parts.get(url);
      return route.fulfill({ body, contentType: typeof body === "string" ? "application/vnd.apple.mpegurl" : "video/mp4" });
    }
    if (url === "https://x.com/home") return route.fulfill({ contentType: "text/html", body: html });
    if (url === "https://x.com/a/status/1/photo/1") return route.fulfill({ contentType: "text/html", body: "Photo 1" });
    if (url.endsWith("HomeTimeline")) return route.fulfill({ json: { data: { media: [
      { type: "photo", media_url_https: pbs + "media/Second.png" }
    ] } } });
    if (url.endsWith("TweetDetail")) {
      const card = JSON.stringify({ type: "video_website", media_entities: {
        ["13_" + cardId]: { type: "video", media_url_https: cardPoster, video_info: { variants: [
          { bitrate: 300, url: cardMovie.replace("card.mp4", "small.mp4") },
          { bitrate: 2500, url: cardMovie }, { url: cardMovie.replace("mp4", "m3u8") },
          { bitrate: 5000, url: movie }, null
        ] } }
      } });
      return route.fulfill({ json: { data: {
        media: [{ type: "video", media_url_https: poster, video_info: { variants: [
          { bitrate: 300, url: movie.replace("sample", "small") },
          { bitrate: 2500, url: movie }, { url: movie.replace("mp4", "m3u8") }
        ] } }],
        replies: [websiteCard(card), websiteCard("{")]
      } } });
    }
    if (url === pbs + "media/First?format=jpg&name=small") return route.fulfill({ contentType: "image/jpeg", body: jpg });
    if (route.request().resourceType() === "image") return route.fulfill({ contentType: "image/jpeg", body: jpg });
    requests.push(url);
    if (!sources.has(url)) return route.fulfill({ status: 404 });
    const body = sources.get(url);
    const contentType = url.startsWith(cdn) ? "video/mp4" : url === originalGif ? "image/gif" : "image/png";
    return route.fulfill({ contentType, body });
  });
  const page = context.pages()[0];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "warning" && message.text().includes("[X 媒体复制]")) errors.push(message.text());
  });
  await checkToast(page);
  await page.goto("chrome-extension://" + id + "/popup.html");
  assert.equal(await page.locator("small").textContent(), "v" + JSON.parse(readFileSync("package.json")).version);
  await page.getByText("已就绪").waitFor({ timeout: 4000 }).catch(async error => {
    console.error(await page.locator("body").innerText(), errors);
    throw error;
  });
  await checkPostScreenshot(page, worker);
  await page.goto("https://x.com/home");
  await page.waitForSelector("body[data-ready=true]");
  assert.equal(requests.filter(url => sources.has(url)).length, 0);
  await page.locator("img").first().click();
  await page.waitForURL("https://x.com/a/status/1/photo/1", { timeout: 3000 });
  await page.goBack();
  await page.waitForSelector("body[data-ready=true]");
  await carousel(page);
  assert.deepEqual(readFileSync(await copied("X-Right.png")), png);
  await reloadExtension(page);
  await page.mouse.move(360, 100);
  await page.waitForSelector("x-media-copy", { state: "attached", timeout: 3000 });
  await reloadExtension(page);
  await page.mouse.move(350, 100);
  await page.waitForSelector("x-media-copy", { state: "attached", timeout: 3000 });
  assert.equal(await page.locator("x-media-copy").count(), 1);
  await page.mouse.move(478, 46);
  if (process.env.XMC_SCREENSHOT) await page.screenshot({ path: process.env.XMC_SCREENSHOT });
  await page.mouse.click(478, 46);
  assert.deepEqual(readFileSync(await copied("X-Second.png")), png);
  assert.equal(page.url(), "https://x.com/home");
  await page.locator("img").first().click({ modifiers: ["Alt"] });
  assert.deepEqual(readFileSync(await copied("X-First.jpg")), jpg);
  await page.locator("aside").click({ modifiers: ["Alt"] });
  assert.deepEqual(readFileSync(await copied("X-42.mp4")), mp4);
  for (const { name, frames, width, height, duration } of animations) {
    await page.locator(`video[poster$="/${name}.jpg"]`).click({ modifiers: ["Alt"] });
    const output = await copied("X-" + name + ".gif");
    const data = readFileSync(output);
    assert.ok(data.includes(Buffer.from("NETSCAPE2.0\x03\x01\x00\x00\x00")), "GIF 应无限循环");
    const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries",
      "stream=width,height,duration:frame=pts_time", "-of", "json", output]));
    assert.equal(info.frames.length, frames);
    assert.equal(Number(info.streams[0].duration), duration);
    assert.equal(info.streams[0].width, width);
    assert.equal(info.streams[0].height, height);
    const input = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries",
      "frame=pts_time", "-of", "json", join(dir, name + ".mp4")]));
    assert.deepEqual(info.frames.map(frame => frame.pts_time), input.frames.map(frame => frame.pts_time));
    const hashes = execFileSync("ffmpeg", ["-v", "error", "-i", output, "-fps_mode", "passthrough",
      "-f", "framemd5", "-"], { encoding: "utf8" });
    assert.equal(new Set(hashes.trim().split("\n").filter(line => !line.startsWith("#")).map(line => line.split(",").at(-1))).size, frames);
  }
  await page.locator('img[src$="/Original.gif"]').click({ modifiers: ["Alt"] });
  assert.deepEqual(readFileSync(await copied("X-Original.gif")), original);
  await page.evaluate(() => window.scrollTo(0, 250));
  const box = await page.locator("#card").evaluate(el => el.getBoundingClientRect().toJSON());
  await page.mouse.move(box.left + 100, box.top + 100);
  await page.waitForFunction(([x, y]) => document.elementFromPoint(x, y)?.localName === "x-media-copy",
    [box.right - 26, box.top + 26], { timeout: 3000 });
  await page.mouse.click(box.right - 26, box.top + 26);
  assert.deepEqual(readFileSync(await copied("X-" + cardId + ".mp4")), cardVideo);
  assert.equal(page.url(), "https://x.com/home");
  await page.goto("https://x.com/a/status/9");
  await page.waitForSelector("body[data-ready=true]");
  await page.locator("video").click({ modifiers: ["Alt"] });
  const merged = await copied("X-910.mp4");
  const frames = packetHashes(join(dir, "vid.mp4"), "v");
  assert.ok(frames.length === 144 && frames.every(Boolean));
  assert.deepEqual(packetHashes(merged, "v"), frames, "合成后必须保留所有视频帧");
  const audio = packetHashes(join(dir, "aud.mp4"), "a");
  const sound = packetHashes(merged, "a");
  // AVFoundation may trim AAC encoder priming when exporting the track.
  assert.ok(sound.length >= audio.length - 3 && sound.length > 275);
  assert.deepEqual(sound, audio.slice(0, sound.length));
  const { streams } = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries",
    "stream=codec_name,duration", "-of", "json", merged]));
  assert.ok(streams.some(s => s.codec_name === "aac" && Math.abs(s.duration - 6) < 0.05));
  assert.ok(streams.some(s => s.codec_name === "h264" && Math.abs(s.duration - 6) < 0.1));
  assert.deepEqual(readdirSync(join(merged, "..")), ["X-910.mp4"]);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter(url => sources.has(url)), [
    pbs + "media/Right?format=png&name=orig", pbs + "media/Second?format=png&name=orig",
    pbs + "media/First?format=jpg&name=orig", movie, ...animations.map(({ name }) => gifURL(name)), originalGif, cardMovie
  ]);
  console.log("通过 MV3 加载、帖子截图零滚动与逐像素对比、深色浮条、轮播裁切、滚动与缩放、⌥ 点击、XHR 和 fetch、评论区卡片、原文件逐字节对比、跨块传输、HLS 音画合成与逐帧校验、原生与转换 GIF 和 macOS 文件剪贴板验证。");
} finally {
  await context?.close();
  rmSync(dir, { recursive: true, force: true });
}
