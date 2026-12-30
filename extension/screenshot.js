const postScreenshot = (() => {
  const properties = `
    display position inset z-index box-sizing width height min-width min-height max-width max-height
    padding margin border-top border-right border-bottom border-left border-radius box-shadow
    background-color background-position background-size background-repeat background-clip
    flex flex-flow align-items align-self align-content justify-content justify-items justify-self
    grid-template-columns grid-template-rows grid-column grid-row gap order
    overflow scrollbar-width visibility opacity transform transform-origin translate clip-path
    object-fit object-position vertical-align color font-family font-size font-weight font-style font-variant-numeric
    line-height letter-spacing white-space word-break overflow-wrap text-align text-decoration
    text-transform text-overflow direction unicode-bidi -webkit-line-clamp -webkit-box-orient
    fill fill-rule stroke stroke-width stroke-linecap stroke-linejoin
  `.trim().split(/\s+/);

  function videoFrame(video) {
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);
    return canvas.toDataURL();
  }

  async function renderPost(article, width, height, top, bottom, scale) {
    const doc = document.implementation.createHTMLDocument();
    const images = new Map();
    const pending = [];
    const symbols = new Set();

    async function embed(src) {
      if (src.startsWith("data:image/")) return src;
      if (!images.has(src)) images.set(src, chrome.runtime.sendMessage({ action: "postImage", src }));
      const result = await images.get(src);
      if (!result?.image) throw new DOMException("帖子图片加载失败，请稍后重试", "ScreenshotError");
      return result.image;
    }

    function clone(node) {
      if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.data);
      if (!(node instanceof Element) || node.matches("script, style, link, iframe, source")) return;
      const style = getComputedStyle(node);
      if (style.display === "none") return;
      if (node instanceof SVGUseElement && node.href.baseVal.startsWith("#")) {
        const symbol = document.getElementById(node.href.baseVal.slice(1));
        if (symbol instanceof SVGElement && !article.contains(symbol)) symbols.add(symbol);
      }
      const video = node instanceof HTMLVideoElement;
      const copy = video ? doc.createElement("img") : doc.importNode(node, false);
      copy.style.cssText = properties.map(name => name + ":" + style.getPropertyValue(name)).join(";");
      const rect = node.getBoundingClientRect();
      const outside = rect.top < top || rect.bottom > bottom;
      if (copy instanceof HTMLImageElement) {
        copy.removeAttribute("srcset");
        copy.removeAttribute("loading");
        copy.removeAttribute("src");
        if (outside && style.opacity !== "0") {
          const src = video ? (node.readyState >= 2 ? videoFrame(node) : node.poster) : node.currentSrc || node.src;
          pending.push(embed(src).then(data => { copy.src = data; }));
        }
      }
      const background = style.backgroundImage;
      if (background !== "none") {
        const match = background.match(/^url\("(.*)"\)$/);
        if (!match) copy.style.backgroundImage = background;
        else if (outside) pending.push(embed(match[1]).then(data => { copy.style.backgroundImage = 'url("' + data + '")'; }));
      }
      if (!video) {
        for (const child of node.childNodes) {
          const result = clone(child);
          if (result) copy.append(result);
        }
      }
      return copy;
    }

    const copy = clone(article);
    Object.assign(copy.style, { zoom: scale, position: "relative", inset: "auto", margin: "0", transform: "none", translate: "none" });
    await Promise.all(pending);
    const xml = new XMLSerializer();
    const definitions = Array.from(symbols, symbol => xml.serializeToString(symbol)).join("");
    const html = xml.serializeToString(copy);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <defs>${definitions}</defs>
      <foreignObject width="100%" height="100%">${html}</foreignObject></svg>`;
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await image.decode();
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
    for (let parent = article.parentElement; parent; parent = parent.parentElement) {
      const color = getComputedStyle(parent).backgroundColor;
      if (color === "rgba(0, 0, 0, 0)") continue;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, width, height);
      break;
    }
    ctx.drawImage(image, 0, 0);
    return canvas;
  }

  return async function capture(article, host, disabled) {
    const url = location.href;
    const initial = article.getBoundingClientRect();
    const scale = devicePixelRatio;
    const pixels = n => Math.round(n * scale);
    const viewportWidth = pixels(innerWidth);
    const viewportHeight = pixels(visualViewport.height);
    const width = pixels(initial.right) - pixels(initial.left);
    const height = pixels(initial.bottom) - pixels(initial.top);

    function checkPosition() {
      const rect = article.getBoundingClientRect();
      if (disabled() || !article.isConnected || document.hidden || location.href !== url ||
          visualViewport.scale !== 1 || scale !== devicePixelRatio || pixels(innerWidth) !== viewportWidth ||
          pixels(visualViewport.height) !== viewportHeight || rect.width !== initial.width || rect.height !== initial.height ||
          rect.left !== initial.left || rect.top !== initial.top || rect.left < 0 || rect.right > innerWidth || !width || !height) {
        throw new DOMException("帖子位置已变化，请重新截图", "ScreenshotError");
      }
    }

    function visible(y) {
      const x = initial.left + initial.width / 2;
      return article.contains(document.elementsFromPoint(x, y).find(el => el !== host));
    }

    let top = Math.max(0, pixels(initial.top));
    let bottom = Math.min(viewportHeight, pixels(initial.bottom));
    while (top < bottom && !visible(top / scale + 1)) top += pixels(8);
    while (bottom > top && !visible(bottom / scale - 1)) bottom -= pixels(8);
    if (bottom <= top) throw new DOMException("帖子已被遮挡，请重新截图", "ScreenshotError");

    host.setAttribute("data-capturing", "");
    let result;
    try {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      checkPosition();
      result = await chrome.runtime.sendMessage({
        action: "capturePost", x: pixels(initial.left), y: top, width, height: bottom - top, viewportWidth, viewportHeight
      });
      checkPosition();
    } finally {
      host.removeAttribute("data-capturing");
    }
    if (!result?.png) throw new DOMException("截图失败，请保持标签页在前台并重试", "ScreenshotError");
    const blob = new Blob([Uint8Array.fromBase64(result.png)], { type: "image/png" });
    if (bottom - top === height) return blob;

    const canvas = await renderPost(article, width, height, top / scale, bottom / scale, scale);
    checkPosition();
    const frame = await createImageBitmap(blob);
    try {
      canvas.getContext("2d").drawImage(frame, 0, top - pixels(initial.top));
      return await canvas.convertToBlob();
    } finally {
      frame.close();
    }
  };
})();
