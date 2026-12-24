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
    .disc, output, button::after {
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
    .idle .copy, .busy .spinner, .ok .check, .error .warning { opacity: 1; transform: scale(1) }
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
      left: 50%;
      top: clamp(66px, 7vh, 80px);
      transform: translateX(-50%);
      display: flex;
      gap: 8px;
      width: max-content;
      max-width: 92vw;
      padding: 10px 15px;
      border-radius: 20px;
      background-color: rgb(16 20 26 / 84%);
      box-shadow: 0 5px 18px #0002, inset 0 0 0 .75px #ffffff20;
      animation: appear 140ms ease-out;
      transition: opacity 130ms ease-in, translate 130ms ease-in, display 130ms allow-discrete;
    }
    output[hidden] { opacity: 0; translate: 0 -3px }
    @media (max-height: 420px) { output { top: 12px } }
    output.busy { animation-delay: 220ms; animation-fill-mode: backwards }
    output .mark { flex: none }
    small { color: #ffffffbf; font-size: 12px; font-variant-numeric: tabular-nums }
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

  const button = document.createElement("button");
  const disc = document.createElement("span");
  const mark = document.createElement("span");
  const status = document.createElement("output");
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
  status.append(mark.cloneNode(true), label, detail);
  mark.append(icon("copy", "M4 13A2 2 0 0 1 2 11V4.5A2.5 2.5 0 0 1 4.5 2H11a2 2 0 0 1 2 2",
    "M9.5 7h6A2.5 2.5 0 0 1 18 9.5v6a2.5 2.5 0 0 1-2.5 2.5h-6A2.5 2.5 0 0 1 7 15.5v-6A2.5 2.5 0 0 1 9.5 7Z"));
  button.type = "button";
  disc.className = "disc";
  disc.append(mark);
  button.append(disc);
  button.hidden = status.hidden = true;
  root.append(button, status);

  let current;
  let feedback;
  let timer;
  let compact;

  function render() {
    if (!host.isConnected) document.documentElement.append(host);
    const state = feedback && feedback === current ? status.className : "idle";
    const classes = state + (compact ? " compact" : "");
    if (button.className !== classes) button.className = classes;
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

  function notify(media, state, text, extra = "") {
    clearTimeout(timer);
    feedback = media?.url;
    label.textContent = text;
    detail.textContent = extra;
    status.className = state;
    status.hidden = false;
    button.disabled = state === "busy";
    render();
    if (!button.disabled) {
      timer = setTimeout(() => {
        status.hidden = true;
        feedback = undefined;
        render();
      }, state === "error" ? 4200 : 1800);
    }
  }

  return { host, button, show, notify };
})();
