(() => {
  const index = new XMedia.Index();
  const { host, button, camera, show, showCamera, notify } = copyControls;
  const names = { photo: "图片", gif: " GIF", video: "视频" };
  const group = '[data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="tweetPhoto"], a[href*="/photo/"], a[href*="/video/"], [role="group"][aria-label]';
  const disabled = () => /^\/(messages|i\/chat)(\/|$)/.test(location.pathname);
  const resize = new ResizeObserver(schedule);
  let post;
  let target;
  let clips = [];
  let point;
  let scheduled = false;
  let onMedia;

  document.addEventListener("xmc:media", event => {
    if (disabled()) return;
    index.add(event.detail);
    onMedia?.();
  });

  new PerformanceObserver(list => {
    if (disabled()) return;
    for (const { name } of list.getEntries()) {
      if (name.startsWith("https://video.twimg.com/") && name.includes(".m3u8")) {
        index.addStream(name);
        onMedia?.();
      }
    }
  }).observe({ type: "resource", buffered: true });

  function inspect(element) {
    const box = element.closest(group);
    const directImage = element.closest("img");
    const video = directImage ? null : element.closest("video") || box?.querySelector("video");
    const image = directImage || box?.querySelector('img[src*="pbs.twimg.com/"]');
    if (!video && !image) return;
    const poster = video?.poster || image?.currentSrc || image?.src;
    const src = video?.currentSrc || video?.src;
    const info = XMedia.preview(poster);
    if (!info && !XMedia.movie(src) && !video) return;
    const node = video?.getClientRects().length ? video : image || video;
    const rect = node.getBoundingClientRect();
    if (rect.width < 54 || rect.height < 48) return;
    const link = node.closest("a[href*='/status/']")?.href || location.href;
    const media = index.find({ poster, src, link, isVideo: Boolean(video) });
    return { node, rect, media, key: info?.key, kind: media?.kind || (video ? "video" : info.kind) };
  }

  function atPoint(x, y) {
    if (disabled()) return {};
    let article;
    for (const element of document.elementsFromPoint(x, y)) {
      if (element === host) continue;
      article ??= element.closest('article[data-testid="tweet"], [role="article"]');
      const item = inspect(element);
      if (item && x >= item.rect.left && x < item.rect.right && y >= item.rect.top && y < item.rect.bottom) return { article, item };
      if (element.matches('[role="dialog"], article, nav, header, [aria-modal="true"]')) break;
    }
    return { article };
  }

  function positionCamera(article) {
    const menu = article?.querySelector('[data-testid="caret"], button[data-slot="xds-menu-trigger"][aria-haspopup="menu"]');
    if (!menu) return showCamera();
    const rect = menu.getBoundingClientRect();
    const y = rect.top + rect.height / 2;
    if (!rect.width || y < 0 || y > innerHeight || y > article.getBoundingClientRect().top + 96) return showCamera();
    let x = rect.left + rect.width / 2 - 46;
    const under = (x) => document.elementsFromPoint(x, y).find(el => el !== host);
    const neighbor = under(x)?.closest('button, [role="button"]');
    if (neighbor && neighbor !== menu && article.contains(neighbor)) x = neighbor.getBoundingClientRect().left - 20;
    if (!article.contains(under(x))) return showCamera();
    showCamera(article, x, y, getComputedStyle(menu.querySelector("svg") || menu).color);
  }

  function track(node) {
    resize.disconnect();
    clips = [];
    if (post) resize.observe(post);
    if (!node) return;
    resize.observe(node);
    for (let parent = node.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(parent);
      if (overflowX === "visible" && overflowY === "visible") continue;
      clips.push({ parent, x: overflowX !== "visible", y: overflowY !== "visible" });
      resize.observe(parent);
    }
  }

  function visibleBounds(rect) {
    let left = Math.max(0, rect.left);
    let top = Math.max(0, rect.top);
    let right = Math.min(document.documentElement.clientWidth, rect.right);
    let bottom = Math.min(document.documentElement.clientHeight, rect.bottom);
    for (const { parent, x, y } of clips) {
      const bounds = parent.getBoundingClientRect();
      if (x) {
        const start = bounds.left + parent.clientLeft;
        left = Math.max(left, start);
        right = Math.min(right, start + parent.clientWidth);
      }
      if (y) {
        const start = bounds.top + parent.clientTop;
        top = Math.max(top, start);
        bottom = Math.min(bottom, start + parent.clientHeight);
      }
    }
    if (right - left >= 52 && bottom - top >= 52) return { left, right, top };
  }

  function present({ article, item } = {}) {
    if (post !== article || target?.node !== item?.node) {
      post = article;
      track(item?.node);
    }
    positionCamera(article);
    target = item;
    const bounds = item && visibleBounds(item.rect);
    if (!bounds) {
      button.hidden = true;
      return;
    }
    show(item, bounds, "复制" + names[item.kind]);
  }

  function schedule() {
    if (scheduled || !point) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      if (point) present(atPoint(point.x, point.y));
    });
  }

  async function copy(item) {
    if (!item || button.disabled || disabled()) return;
    let current = item.node.isConnected && inspect(item.node);
    if (current && current.key === item.key && current.kind === "video" && !current.media && item.key) {
      notify(current, "busy", "正在读取视频");
      await new Promise(resolve => {
        const timer = setTimeout(resolve, 2500);
        onMedia = () => {
          if (!inspect(item.node)?.media) return;
          clearTimeout(timer);
          resolve();
        };
      });
      onMedia = undefined;
      current = item.node.isConnected && inspect(item.node);
    }
    if (!current || disabled() || item.key !== current.key || (item.media && current.media?.url !== item.media.url)) {
      return notify(null, "error", "媒体已切换，请重新选择");
    }
    const media = current.media;
    if (!media) return notify(null, "error", "暂未获取视频地址，请播放后再试");
    const pending = "正在复制" + names[media.kind];
    notify(current, "busy", pending);
    let port;
    function done(state, text, detail) {
      notify(current, state, text, detail);
      port?.disconnect();
    }
    try {
      port = chrome.runtime.connect({ name: "xmc" });
      port.onMessage.addListener(result => {
        if (result.error) return done("error", result.error);
        if (result.ok) return done("ok", "已复制 " + result.format, size(result.size));
        if (result.converting) return notify(current, "busy", "正在生成 GIF");
        if (result.muxing) return notify(current, "busy", "正在合成 MP4");
        const amount = result.total ? Math.floor(result.received / result.total * 100) + "%" : size(result.received);
        notify(current, "busy", pending, amount);
      });
      port.onDisconnect.addListener(() => {
        if (chrome.runtime.lastError || button.disabled) done("error", "复制中断，请刷新页面重试");
      });
      port.postMessage(media);
    } catch {
      done("error", "扩展已更新，请刷新页面重试");
    }
  }

  function size(bytes) {
    return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + " MB" : Math.ceil(bytes / 1024) + " KB";
  }

  camera.addEventListener("click", async event => {
    if (!event.isTrusted || camera.disabled || disabled() || !post?.isConnected) return;
    if (event.detail && atPoint(event.clientX, event.clientY).article !== post) return schedule();
    const item = { post };
    const url = location.href;
    notify(item, "busy", "正在复制截图");
    try {
      const result = await chrome.runtime.sendMessage({ action: "allowScreenshot" });
      if (!result?.allowed) return notify(item, "error", "未获得截图权限");
      if (disabled() || location.href !== url) return notify(item, "error", "页面已切换，已取消截图");
      const blob = await postScreenshot(item.post, host, disabled);
      if (document.hidden || location.href !== url) return notify(item, "error", "页面已切换，已取消截图");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      notify(item, "ok", "已复制帖子截图", size(blob.size));
    } catch (error) {
      console.warn("[X 媒体复制] 截图失败", error.name);
      notify(item, "error", error.name === "ScreenshotError" ? error.message : "截图复制失败，请保持页面在前台并重试");
    }
  });
  button.addEventListener("click", event => {
    if (!event.isTrusted) return;
    if (event.detail && atPoint(event.clientX, event.clientY).item?.node !== target?.node) {
      schedule();
      return;
    }
    copy(target);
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
  window.addEventListener("scroll", schedule, true);
  window.addEventListener("resize", schedule);
  window.addEventListener("click", event => {
    if (!event.isTrusted || !event.altKey || event.button !== 0 || event.target === host) return;
    const { item } = atPoint(event.clientX, event.clientY);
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
