(() => {
  const index = new XMedia.Index();
  const names = { photo: "图片", gif: " GIF", video: "视频" };
  const group = '[data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="tweetPhoto"], a[href*="/photo/"], a[href*="/video/"], [role="group"][aria-label]';
  const disabled = () => /^\/(messages|i\/chat)(\/|$)/.test(location.pathname);
  document.addEventListener("xmc:media", event => {
    if (!disabled()) index.add(event.detail);
  });

  const host = document.createElement("x-media-copy");
  const root = host.attachShadow({ mode: "closed" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync([
    ":host{all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483646!important}",
    "button,output{position:absolute;box-sizing:border-box;display:flex;align-items:center;gap:7px;color:white;font:600 13px/1.4 -apple-system,BlinkMacSystemFont,sans-serif;white-space:nowrap;background:rgba(11,18,26,.84);border:1px solid #ffffff38;border-radius:22px;box-shadow:0 2px 10px #0002;backdrop-filter:blur(14px)}",
    "button{height:34px;padding:0 12px;transform:translateX(-100%);pointer-events:auto;cursor:pointer;transition:background .12s}",
    "button:hover,button:focus-visible{background:#0a78be;outline:2px solid white;outline-offset:1px}",
    "button:active{background:#005b92}",
    "button:disabled{cursor:wait}",
    "i{position:relative;width:15px;height:16px;display:block}",
    "i:before,i:after{content:'';position:absolute;box-sizing:border-box;width:11px;height:12px;border:1.6px solid currentColor;border-radius:3px}",
    "i:before{left:0;top:0;clip-path:polygon(0 0,100% 0,100% 25%,25% 25%,25% 100%,0 100%)}",
    "i:after{bottom:0;right:0}",
    "button.compact{padding:0 9px}button.compact span,[hidden]{display:none}",
    "output{left:50%;bottom:clamp(32px,9vh,92px);transform:translateX(-50%);padding:11px 18px;max-width:92vw;white-space:normal;font-size:14px}",
    "output:before{content:'';width:8px;height:8px;border-radius:50%;background:#56c1ff;flex:none}",
    "output.ok:before{background:#45dd9c}output.error:before{background:#ff826f}",
    "@media(prefers-reduced-motion:reduce){button{transition:none}}"
  ].join("\n"));
  root.adoptedStyleSheets = [sheet];
  const button = document.createElement("button");
  const label = document.createElement("span");
  const status = document.createElement("output");
  status.setAttribute("role", "status");
  button.type = "button";
  button.append(document.createElement("i"), label);
  button.hidden = status.hidden = true;
  root.append(button, status);

  let target;
  let busy = false;
  let timer;
  let point;
  let scheduled = false;

  function inspect(element) {
    const box = element.closest(group);
    const video = element.closest("video") || box?.querySelector("video");
    const image = element.closest("img") || box?.querySelector('img[src*="pbs.twimg.com/"]');
    if (!video && !image) return;
    const poster = video?.poster || image?.currentSrc || image?.src;
    const src = video?.currentSrc || video?.src;
    const info = XMedia.preview(poster);
    const link = element.closest("a[href*='/status/']")?.href || location.href;
    if (!info && !XMedia.movie(src) && !video) return;
    const media = index.find({ poster, src, link, isVideo: Boolean(video) });
    const node = video?.getClientRects().length ? video : image || video;
    const rect = node.getBoundingClientRect();
    if (rect.width < 54 || rect.height < 48 || rect.bottom < 48) return;
    return { node, rect, media, kind: media?.kind || (video ? "video" : info?.kind) };
  }

  function atPoint(x, y) {
    if (disabled()) return;
    for (const element of document.elementsFromPoint(x, y)) {
      if (element === host) return target;
      const item = inspect(element);
      if (item && x >= item.rect.left && x < item.rect.right && y >= item.rect.top && y < item.rect.bottom) return item;
      if (element.matches('[role="dialog"], article, nav, header, [aria-modal="true"]')) break;
    }
  }

  function mount() {
    if (!host.isConnected) document.documentElement.append(host);
  }

  function present(item) {
    target = item;
    if (!item) {
      button.hidden = true;
      return;
    }
    const { rect, kind } = item;
    mount();
    button.style.left = Math.min(innerWidth, rect.right) - 9 + "px";
    button.style.top = Math.max(0, rect.top) + 9 + "px";
    button.classList.toggle("compact", rect.width < 138);
    const title = "复制" + names[kind];
    if (label.textContent !== title) {
      label.textContent = title;
      button.setAttribute("aria-label", title);
      button.title = title + " · 也可按住 ⌥ 点选媒体";
    }
    button.hidden = false;
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      if (point) present(atPoint(point.x, point.y));
    });
  }

  function message(text, state = "") {
    mount();
    clearTimeout(timer);
    status.className = state;
    status.textContent = text;
    status.hidden = false;
    if (state) timer = setTimeout(() => { status.hidden = true; }, state === "error" ? 4600 : 2200);
  }

  function copy(item) {
    if (!item || busy || disabled()) return;
    const current = item.node.isConnected && inspect(item.node);
    if (!current || (item.media && current.media?.url !== item.media.url)) {
      return message("媒体已切换，请重新选择", "error");
    }
    const media = current.media;
    if (!media) return message("没有找到完整 MP4，请打开这条推文再试", "error");
    const name = names[media.kind];
    busy = button.disabled = true;
    message("正在复制" + name + "…");
    let port;
    function done(text, state) {
      busy = button.disabled = false;
      message(text, state);
      port?.disconnect();
    }
    try {
      port = chrome.runtime.connect({ name: "xmc" });
      port.onMessage.addListener(result => {
        if (result.error) return done(result.error, "error");
        if (result.ok) return done("已复制" + name + " · " + result.format + " · " + size(result.size), "ok");
        if (result.converting) return message("正在生成 GIF…");
        const amount = result.total ? Math.floor(result.received / result.total * 100) + "%" : size(result.received);
        message("正在复制" + name + " · " + amount);
      });
      port.onDisconnect.addListener(() => {
        if (chrome.runtime.lastError || busy) done("复制中断，请刷新页面重试", "error");
      });
      port.postMessage(media);
    } catch {
      done("扩展已更新，请刷新页面重试", "error");
    }
  }

  function size(bytes) {
    return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + " MB" : Math.ceil(bytes / 1024) + " KB";
  }

  button.addEventListener("click", event => {
    if (event.isTrusted) copy(target);
  });
  window.addEventListener("pointermove", event => {
    if (!event.isTrusted || event.pointerType === "touch") return;
    point = { x: event.clientX, y: event.clientY };
    schedule();
  }, true);
  window.addEventListener("pointerout", event => {
    if (!event.relatedTarget) {
      point = undefined;
      present();
    }
  }, true);
  window.addEventListener("scroll", () => {
    if (target) present();
    schedule();
  }, true);
  window.addEventListener("resize", schedule);
  window.addEventListener("click", event => {
    if (!event.isTrusted || !event.altKey || event.button !== 0 || event.target === host) return;
    const item = atPoint(event.clientX, event.clientY);
    if (!item) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    copy(item);
  }, true);
  window.addEventListener("keydown", event => {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    if (event.key === "Escape") present();
    if (event.altKey && event.key === "Enter" && !event.repeat && !disabled()) {
      const item = inspect(event.target);
      if (!item) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      copy(item);
    }
  }, true);
})();
