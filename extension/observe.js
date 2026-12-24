(() => {
  const relevant = (url) => {
    if (/^\/(messages|i\/chat)(\/|$)/.test(location.pathname)) return false;
    const { hostname, pathname } = new URL(url, location.href);
    return /^(api\.)?(x|twitter)\.com$/.test(hostname)
      && /\/(graphql|timeline)\//.test(pathname)
      && !/message|chat|inbox/i.test(pathname);
  };

  function publish(payload) {
    const stack = [payload];
    while (stack.length) {
      const item = stack.pop();
      if (!item || typeof item !== "object") continue;
      const poster = item.media_url_https ?? item.mediaUrlHttps ?? item.preview_image_url;
      if (poster && ["photo", "video", "animated_gif"].includes(item.type)) {
        const variants = (item.video_info ?? item.videoInfo)?.variants ?? item.variants;
        if (item.type === "photo" || Array.isArray(variants)) {
          document.dispatchEvent(new CustomEvent("xmc:media", {
            detail: {
              type: item.type,
              poster,
              link: item.expanded_url ?? item.expandedUrl,
              variants: variants?.map(({ url, bitrate, bit_rate }) => ({ url, bitrate: bitrate ?? bit_rate }))
            }
          }));
        }
      } else {
        for (const child of Object.values(item)) {
          if (child && typeof child === "object") stack.push(child);
        }
      }
    }
  }

  function inspect(xhr) {
    if (xhr.status !== 200 || !relevant(xhr.responseURL)) return;
    if (xhr.responseType === "json") return publish(xhr.response);
    if (xhr.responseType && xhr.responseType !== "text") return;
    if (!xhr.responseText.includes("twimg.com")) return;
    try {
      publish(JSON.parse(xhr.responseText));
    } catch (error) {
      console.debug("[X 媒体复制] 忽略无法解析的媒体信息", error.name);
    }
  }

  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (...args) {
    const result = originalOpen.apply(this, args);
    if (relevant(args[1])) this.addEventListener("load", () => inspect(this), { once: true });
    return result;
  };

  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const request = originalFetch.apply(this, args);
    request.then(response => {
      if (response.ok && relevant(response.url)) return response.clone().json().then(publish);
    }).catch(error => {
      if (error instanceof SyntaxError) console.debug("[X 媒体复制] 忽略非 JSON 响应");
    });
    return request;
  };
})();
