importScripts("media.js", "hls.js");

const limit = 512 * 1024 * 1024;
let busy = false;

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== "install" && reason !== "update") return;
  const scripts = chrome.runtime.getManifest().content_scripts;
  const tabs = await chrome.tabs.query({ url: scripts[0].matches, discarded: false });
  await Promise.all(tabs.map(async ({ id: tabId, url }) => {
    if (!url || /^\/(messages|i\/chat)/.test(new URL(url).pathname)) return;
    try {
      const [page] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => /^(x|twitter)\.com$/.test(location.hostname) && location.protocol === "https:" &&
          !/^\/(messages|i\/chat)/.test(location.pathname) && typeof copyControls === "undefined"
      });
      if (!page?.result) return;
      const target = { tabId, documentIds: [page.documentId] };
      for (const { js: files, world } of scripts) {
        await chrome.scripting.executeScript({ target, files, world });
      }
    } catch (error) {
      console.debug("[X 媒体复制] 未能接管标签页", error.message);
    }
  }));
});

function helper() {
  const port = chrome.runtime.connectNative("local.x_media_copy");
  let pending;
  let failure;
  port.onMessage.addListener(reply => {
    if (reply.ok) pending?.resolve(reply);
    else pending?.reject(new Error(reply.error || "Mac 助手未能复制文件"));
    pending = undefined;
  });
  port.onDisconnect.addListener(() => {
    const reason = chrome.runtime.lastError?.message;
    failure = new Error(reason?.includes("not found") ? "请先安装 X 媒体复制 Mac 助手" : "Mac 助手已断开，请检查安装");
    pending?.reject(failure);
  });
  return {
    request(message) {
      return new Promise((resolve, reject) => {
        if (failure) return reject(failure);
        pending = { resolve, reject };
        port.postMessage(message);
      });
    },
    close() { port.disconnect(); }
  };
}

async function transfer(media, progress, controller) {
  const host = helper();
  const timeout = setTimeout(() => controller.abort(), 5 * 60 * 1000);
  let received = 0;
  let lastUpdate = 0;

  async function request(url) {
    const response = await fetch(url, {
      credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: controller.signal
    });
    if (response.status !== 200 || !response.body) throw new Error("X 未提供完整文件（HTTP " + response.status + "）");
    return response;
  }

  async function sendTrack(urls) {
    const buffer = new Uint8Array(384 * 1024);
    const start = received;
    let used = 0;
    for (const url of urls) {
      const response = await request(url);
      const total = response.headers.has("content-encoding") ? 0 : Number(response.headers.get("content-length")) || 0;
      if (received + total > limit) throw new Error("文件超过 512 MB，无法复制");
      const before = received;
      const body = media.hls && url === urls[0] ? [await XHls.initialization(response)] : response.body;
      for await (const bytes of body) {
        received += bytes.length;
        if (received > limit) throw new Error("文件超过 512 MB，无法复制");
        for (let offset = 0; offset < bytes.length;) {
          const length = Math.min(buffer.length - used, bytes.length - offset);
          buffer.set(bytes.subarray(offset, offset + length), used);
          used += length;
          offset += length;
          if (used === buffer.length) {
            await host.request({ action: "chunk", data: buffer.toBase64() });
            used = 0;
          }
        }
        if (Date.now() - lastUpdate > 150) {
          progress({ received, total: media.hls ? 0 : total });
          lastUpdate = Date.now();
        }
      }
      if (before === received || (total && received - before !== total)) {
        throw new Error("文件下载不完整，请重新复制");
      }
    }
    if (used) await host.request({ action: "chunk", data: buffer.subarray(0, used).toBase64() });
    return received - start;
  }

  try {
    const plan = media.hls ? await XHls.plan(media, request) : null;
    await host.request({
      action: "begin", kind: plan ? "hls" : media.kind, id: media.id,
      audio: Boolean(plan?.audio.length), duration: plan?.duration
    });
    let size = await sendTrack(plan ? plan.video : [media.url]);
    if (plan?.audio.length) {
      await host.request({ action: "audio", size });
      size = await sendTrack(plan.audio);
    }
    controller.signal.throwIfAborted();
    if (media.kind === "gif") progress({ converting: true });
    if (plan) progress({ muxing: true });
    return await host.request({ action: "finish", size });
  } finally {
    clearTimeout(timeout);
    controller.abort();
    host.close();
  }
}

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== "xmc" || port.sender?.frameId !== 0 ||
      !/^https:\/\/(x|twitter)\.com\//.test(port.sender.url)) return port.disconnect();
  const controller = new AbortController();
  let closed = false;
  port.onDisconnect.addListener(() => {
    closed = true;
    controller.abort();
  });
  function send(message) {
    if (!closed) port.postMessage(message);
  }
  async function start(input) {
    port.onMessage.removeListener(start);
    const media = XMedia.validate(input);
    if (!media) return send({ error: "无法识别这个 X 媒体地址" });
    if (busy) return send({ error: "正在复制其他文件，请稍后再试" });
    busy = true;
    try {
      send(await transfer(media, send, controller));
    } catch (error) {
      const message = error.name === "AbortError" ? "下载超时，请重试" :
        error instanceof TypeError ? "无法下载，请检查网络或刷新推文" : error.message;
      send({ error: message });
    } finally {
      busy = false;
    }
  }
  port.onMessage.addListener(start);
});

let lastCapture = 0;

async function capturePost(sender, crop) {
  const { id, windowId } = sender.tab;
  async function checkTab() {
    const [tab] = await chrome.tabs.query({ windowId, active: true });
    if (tab?.id !== id || tab.url !== sender.url) throw new Error("标签页已切换");
  }

  const { x, y, width, height, viewportWidth, viewportHeight } = crop;
  if (![x, y, width, height, viewportWidth, viewportHeight].every(Number.isSafeInteger) ||
      x < 0 || y < 0 || width <= 0 || height <= 0 ||
      x + width > viewportWidth || y + height > viewportHeight) throw new Error("无效的截图范围");

  const delay = lastCapture + 550 - Date.now();
  if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
  await checkTab();
  lastCapture = Date.now();
  const png = await chrome.tabs.captureVisibleTab(windowId, { format: "png" });
  await checkTab();
  const bytes = Uint8Array.fromBase64(png.split(",")[1]);
  const frame = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  try {
    if (Math.abs(frame.width - viewportWidth) > 2 || Math.abs(frame.height - viewportHeight) > 2 ||
        x + width > frame.width || y + height > frame.height) throw new Error("窗口大小已变化");
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d").drawImage(frame, -x, -y);
    const image = await canvas.convertToBlob();
    return { png: (await image.bytes()).toBase64() };
  } finally {
    frame.close();
  }
}

async function postImage(src) {
  if (typeof src !== "string" || !/^https:\/\/(?:pbs\.twimg\.com\/|abs(?:-0)?\.twimg\.com\/emoji\/)/.test(src)) {
    throw new Error("无效的帖子图片地址");
  }
  const response = await fetch(src, {
    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10000)
  });
  const type = response.headers.get("content-type")?.split(";")[0];
  if (!response.ok || !/^image\/(?:png|jpeg|gif|webp|avif|svg\+xml)$/.test(type)) throw new Error("无效的帖子图片");
  return { image: "data:" + type + ";base64," + (await response.bytes()).toBase64() };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.frameId !== 0 || !sender.tab || !/^https:\/\/(x|twitter)\.com\/(?!messages|i\/chat)/.test(sender.url)) return;
  if (message.action === "allowScreenshot") {
    chrome.permissions.request({ origins: ["<all_urls>"] })
      .then(allowed => respond({ allowed }), () => respond({ allowed: false }));
    return true;
  }
  if (message.action === "postImage") {
    postImage(message.src).then(respond, () => respond({ error: true }));
    return true;
  }
  if (message.action === "capturePost") {
    capturePost(sender, message).then(respond, () => respond({ error: true }));
    return true;
  }
});
