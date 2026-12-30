const copyControls = (() => {
  const host = document.createElement("x-media-copy");
  const root = host.attachShadow({ mode: "closed" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    :host {
      all: initial !important;
      position: fixed !important;
      inset: 0 !important;
      z-index: 2147483646 !important;
      pointer-events: none !important;
    }
    :host([data-capturing]) { opacity: 0 !important }
    button, output, .disc, .mark {
      display: grid;
      place-items: center;
      box-sizing: border-box;
      color: #fff;
      font: 500 13px/1.4 -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-font-smoothing: antialiased;
      user-select: none;
    }
    button {
      position: absolute;
      width: 44px;
      height: 44px;
      margin: 0;
      padding: 0;
      border: 0;
      background: none;
      cursor: pointer;
      outline: none;
      pointer-events: auto;
      transform: translateX(-100%);
    }
    [hidden] { display: none }
    .disc, button::after {
      background-color: rgb(16 20 26 / 62%);
      backdrop-filter: blur(16px) saturate(135%);
      box-shadow: 0 1px 4px #0002, inset 0 0 0 .75px #ffffff25;
    }
    .disc {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      transition: transform 150ms ease-out, background-color 150ms, box-shadow 150ms;
      animation: appear 140ms ease-out;
    }
    .mark { width: 18px; height: 18px }
    svg {
      grid-area: 1 / 1;
      width: 100%;
      height: 100%;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
      opacity: 0;
      transform: scale(.7);
      transition: opacity 120ms, transform 160ms ease-out;
    }
    .idle .copy, .idle .camera, .busy .spinner, .ok .check, .error .warning { opacity: 1; transform: scale(1) }
    .copy path { transition: transform 160ms ease-out }
    .busy .spinner { animation: spin .8s linear infinite }
    .ok .check { color: #8df8ce; stroke-width: 2.25 }
    .error .warning { color: #ffb2a5 }
    button:enabled:is(:hover,:focus-visible) .disc {
      background-color: rgb(16 20 26 / 81%);
      box-shadow: 0 2px 8px #0003, inset 0 0 0 .75px #ffffff30;
      transform: scale(1.06);
    }
    button:hover .copy path:first-child { transform: translate(-.55px,-.55px) }
    button:hover .copy path:last-child { transform: translate(.55px,.55px) }
    button:focus-visible .disc { outline: 2px solid #fff; outline-offset: 2px }
    button:enabled:active .disc { transform: scale(.94); transition-duration: 70ms }
    button[data-action="screenshot"] { width: 34px; height: 34px }
    button[data-action="screenshot"].idle .disc {
      background: transparent;
      box-shadow: none;
      backdrop-filter: none;
    }
    button[data-action="screenshot"].idle .mark { color: var(--icon-color) }
    button[data-action="screenshot"].idle:is(:hover,:focus-visible) .disc { background: #1d9bf01a }
    button[data-action="screenshot"].idle:is(:hover,:focus-visible) .mark { color: #1d9bf0 }
    button[data-action="screenshot"]:focus-visible .disc { outline-color: #1d9bf0 }
    button:disabled { cursor: progress }
    button::after {
      position: absolute;
      right: 100%;
      padding: 5px 9px;
      border-radius: 8px;
      background-color: rgb(16 20 26 / 84%);
      font-size: 12px;
      white-space: nowrap;
      pointer-events: none;
      opacity: 0;
      transform: translateX(2px);
      transition: opacity 100ms, transform 120ms;
    }
    button.idle:not(.compact)::after { content: attr(aria-label) }
    button:is(:hover,:focus-visible)::after {
      opacity: 1;
      transform: none;
      transition-delay: 550ms;
    }
    output {
      position: absolute;
      left: 0;
      top: 0;
      display: flex;
      gap: 8px;
      width: max-content;
      max-width: calc(100vw - 24px);
      min-height: 36px;
      padding: 6px 19px 6px 9px;
      border-radius: 9999px;
      font: 500 15px/20px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
      background-color: rgb(16 20 26 / 86%);
      backdrop-filter: blur(14px) saturate(180%);
      box-shadow: inset 0 0 0 .75px #ffffff30, 0 10px 28px -8px rgb(15 20 25 / 36%);
      animation: appear 200ms cubic-bezier(.4,0,.2,1);
      transition: opacity 150ms ease-in, translate 150ms ease-in, display 150ms allow-discrete;
    }
    output[hidden] { opacity: 0; translate: 0 -3px }
    output.busy { animation-delay: 220ms; animation-fill-mode: backwards }
    output .mark { flex: none; width: 20px; height: 20px }
    canvas {
      flex: none;
      width: 24px;
      height: 24px;
      border-radius: 50%;
      box-shadow: 0 0 0 1px #ffffff30;
    }
    small { color: #ffffffc9; font-size: 13px; font-weight: 400; font-variant-numeric: tabular-nums }
    small:empty { display: none }
    @keyframes appear { from { opacity: 0; translate: 0 -2px } }
    @keyframes spin { to { rotate: 1turn } }
    @media (prefers-reduced-motion: reduce) {
      *, button::after, .disc, .busy .spinner { transition: none !important; animation: none !important }
      .disc, .copy path { transform: none !important }
    }
  `);
  root.adoptedStyleSheets = [sheet];

  function icon(name, ...paths) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", name);
    svg.setAttribute("viewBox", "0 0 20 20");
    for (const data of paths) {
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", data);
      svg.append(path);
    }
    return svg;
  }

  const mark = document.createElement("span");
  const status = document.createElement("output");
  const preview = document.createElement("canvas");
  preview.width = preview.height = 48;
  preview.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  const detail = document.createElement("small");
  mark.className = "mark";
  mark.setAttribute("aria-hidden", "true");
  mark.append(
    icon("spinner", "M17.5 10A7.5 7.5 0 1 1 10 2.5"),
    icon("check", "M3.5 10.5 8 15 16.5 5.5"),
    icon("warning", "M18 10A8 8 0 1 1 2 10 8 8 0 1 1 18 10M10 6v4.5m0 3v.1")
  );
  status.setAttribute("role", "status");
  status.append(mark.cloneNode(true), preview, label, detail);
  function control(symbol) {
    const button = document.createElement("button");
    const disc = document.createElement("span");
    const glyph = mark.cloneNode(true);
    glyph.append(symbol);
    disc.className = "disc";
    disc.append(glyph);
    button.type = "button";
    button.hidden = true;
    button.append(disc);
    return button;
  }

  const button = control(icon("copy", "M4 13A2 2 0 0 1 2 11V4.5A2.5 2.5 0 0 1 4.5 2H11a2 2 0 0 1 2 2",
    "M9.5 7h6A2.5 2.5 0 0 1 18 9.5v6a2.5 2.5 0 0 1-2.5 2.5h-6A2.5 2.5 0 0 1 7 15.5v-6A2.5 2.5 0 0 1 9.5 7Z"));
  const camera = control(icon("camera", "M4 5.5h2l1.5-2.4h5L14 5.5h2a2 2 0 0 1 2 2v7.4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7.5a2 2 0 0 1 2-2Z",
    "M13.2 11a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 1 1 6.4 0Z"));
  camera.dataset.action = "screenshot";
  camera.setAttribute("aria-label", "复制帖子截图");
  status.hidden = true;
  root.append(button, camera, status);

  let post;
  let current;
  let feedback;
  let timer;
  let layoutTimer;
  let compact;
  let disposed = false;

  function mount() {
    const previous = document.querySelector("html > x-media-copy");
    // 没有卸载监听器的旧脚本会重新挂载被移除的按钮，放到无插槽的宿主内使其保持连接且不可见。
    if (previous) host.append(previous);
    document.documentElement.append(host);
  }

  function render() {
    if (disposed) return;
    if (!host.isConnected) mount();
    const state = feedback && feedback === current ? status.className : "idle";
    const classes = state + (compact ? " compact" : "");
    if (button.className !== classes) button.className = classes;
    const cameraState = post && feedback === post ? status.className : "idle";
    if (camera.className !== cameraState) camera.className = cameraState;
  }

  function showCamera(article, x, y, color) {
    post = article;
    camera.hidden = !article;
    if (!article) return;
    camera.style.left = Math.round(x) + 17 + "px";
    camera.style.top = Math.round(y) - 17 + "px";
    camera.style.setProperty("--icon-color", color);
    render();
  }

  function show(item, rect, title) {
    current = item.media?.url;
    button.style.left = Math.round(rect.right) - 4 + "px";
    button.style.top = Math.round(rect.top) + 4 + "px";
    compact = rect.right - rect.left < 128;
    if (button.getAttribute("aria-label") !== title) button.setAttribute("aria-label", title);
    render();
    button.hidden = false;
  }

  function thumbnail(node) {
    preview.hidden = true;
    const width = node?.naturalWidth || node?.videoWidth;
    const height = node?.naturalHeight || node?.videoHeight;
    const side = Math.min(width, height);
    if (!side || (node instanceof HTMLVideoElement && node.readyState < 2)) return;
    const context = preview.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, preview.width, preview.height);
    context.drawImage(node, (width - side) / 2, (height - side) / 2, side, side, 0, 0, preview.width, preview.height);
    preview.hidden = false;
  }

  function position() {
    const column = document.querySelector('main [data-testid="primaryColumn"]') || document.querySelector("main");
    const bounds = column?.getBoundingClientRect();
    const center = bounds?.width ? bounds.left + bounds.width / 2 : innerWidth / 2;
    const box = status.getBoundingClientRect();
    const tabs = column?.querySelector('[role="tablist"]')?.getBoundingClientRect();
    let top = tabs && tabs.bottom > 0 && tabs.bottom < 140 ? tabs.bottom + 16 : 68;
    for (const banner of column?.querySelectorAll('[role="status"]') || []) {
      if (getComputedStyle(banner).position !== "sticky") continue;
      const rect = banner.querySelector('button, [role="button"]')?.getBoundingClientRect();
      if (rect?.height && rect.top < top + box.height) top = Math.max(top, rect.bottom + 10);
    }
    const left = Math.max(12, Math.min(innerWidth - box.width - 12, center - box.width / 2));
    top = Math.max(12, Math.min(innerHeight - box.height - 12, top));
    status.style.left = Math.round(left) + "px";
    status.style.top = Math.round(top) + "px";
  }

  function notify(item, state, text, extra = "") {
    if (disposed) return;
    clearTimeout(timer);
    if (!button.disabled) thumbnail(item?.node);
    feedback = item?.post || item?.media?.url;
    label.textContent = text;
    detail.textContent = extra;
    status.className = state;
    status.hidden = false;
    camera.disabled = button.disabled = state === "busy";
    render();
    position();
    if (!layoutTimer) layoutTimer = setInterval(position, 200);
    if (!button.disabled) {
      timer = setTimeout(() => {
        clearInterval(layoutTimer);
        layoutTimer = undefined;
        status.hidden = true;
        feedback = undefined;
        render();
      }, state === "error" ? 4200 : 1800);
    }
  }

  function dispose() {
    disposed = true;
    clearTimeout(timer);
    clearInterval(layoutTimer);
    host.remove();
  }

  return { host, button, camera, show, showCamera, notify, dispose, mount };
})();
