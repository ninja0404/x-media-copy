importScripts("media.js", "hls.js");

const limit = 512 * 1024 * 1024;
let busy = false;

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
