globalThis.XHls = (() => {
  const invalid = () => new Error("X 视频播放清单不完整或格式不支持");

  async function readMetadata(response) {
    const data = new Uint8Array(1024 * 1024);
    let size = 0;
    for await (const bytes of response.body) {
      if (size + bytes.length > data.length) throw invalid();
      data.set(bytes, size);
      size += bytes.length;
    }
    return data.subarray(0, size);
  }

  async function initialization(response) {
    const data = await readMetadata(response);
    const view = new DataView(data.buffer, data.byteOffset, data.length);
    const path = ["moov", "trak", "mdia", "mdhd"];
    function findHeader(start, end, depth) {
      for (let p = start; p + 8 <= end;) {
        const size = view.getUint32(p);
        if (size < 8 || p + size > end) throw invalid();
        if (String.fromCharCode(...data.subarray(p + 4, p + 8)) === path[depth]) {
          if (depth + 1 < path.length) return findHeader(p + 8, p + size, depth + 1);
          const version = data[p + 8];
          if (version > 1 || size < (version ? 44 : 32)) throw invalid();
          // AVFoundation adds X's prefilled mdhd duration to the fragment timeline.
          data.fill(0, p + (version ? 32 : 24), p + (version ? 40 : 28));
          return data;
        }
        p += size;
      }
      throw invalid();
    }
    return findHeader(0, data.length, 0);
  }

  async function lines(url, request) {
    const text = new TextDecoder().decode(await readMetadata(await request(url)));
    const items = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (items[0] !== "#EXTM3U") throw invalid();
    if (items.some(s => /^#EXT-X-(SESSION-KEY|KEY):/.test(s))) throw new Error("不支持加密视频");
    return items;
  }

  function attributes(line) {
    const fields = Object.create(null);
    for (const [, key, value] of line.matchAll(/[:,]([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) {
      fields[key] = value.replace(/^"|"$/g, "");
    }
    return fields;
  }

  function select(items) {
    const groups = new Map();
    let best;
    for (const [i, line] of items.entries()) {
      if (line.startsWith("#EXT-X-MEDIA:")) {
        const fields = attributes(line);
        if (fields.TYPE === "AUDIO") groups.set(fields["GROUP-ID"], fields.URI);
      }
      if (!line.startsWith("#EXT-X-STREAM-INF:")) continue;
      const { AUDIO, BANDWIDTH, CODECS } = attributes(line);
      if (!CODECS?.includes("avc1.") || !(Number(BANDWIDTH) > 0)) continue;
      if (!best || Number(BANDWIDTH) > best.rate) {
        best = { rate: Number(BANDWIDTH), video: items[i + 1], group: AUDIO, sound: CODECS.includes("mp4a.") };
      }
    }
    if (!best) throw invalid();
    const audio = groups.get(best.group);
    if ((best.group || best.sound) && !audio) throw invalid();
    return { video: best.video, audio };
  }

  async function plan(media, request) {
    const root = new URL("../", media.url);
    function resolve(path, pattern) {
      if (!path || !URL.canParse(path, media.url)) throw invalid();
      const url = new URL(path, media.url);
      if (url.origin !== root.origin || url.username || url.password || url.hash ||
          !url.pathname.startsWith(root.pathname)) throw invalid();
      const match = url.pathname.slice(root.pathname.length).match(pattern);
      if (!match) throw invalid();
      return { url: url.href, match };
    }

    async function track(path, audio) {
      const playlist = resolve(path, audio ? /^pl\/mp4a\/(\d+)\/[\w-]+\.m3u8$/ : /^pl\/avc1\/(\d+x\d+)\/[\w-]+\.m3u8$/);
      const items = await lines(playlist.url, request);
      if (items.at(-1) !== "#EXT-X-ENDLIST" || items.some(s => /^#EXT-X-(GAP|BYTERANGE|DISCONTINUITY)/.test(s))) {
        throw invalid();
      }
      const parts = [];
      let end = 0;
      let duration = 0;
      for (const [i, line] of items.entries()) {
        const init = line.startsWith("#EXT-X-MAP:");
        if (!init && line.startsWith("#")) continue;
        if (init !== (parts.length === 0)) throw invalid();
        const source = init ? attributes(line).URI : line;
        const { url, match } = resolve(source, /^(vid\/avc1|aud\/mp4a)\/(\d+)\/(\d+)\/([\dx]+)\/[\w-]+\.(mp4|m4s)$/);
        const [, type, start, stop, quality, ext] = match;
        if (type !== (audio ? "aud/mp4a" : "vid/avc1") || quality !== playlist.match[1] ||
            Number(start) !== end || (init ? ext !== "mp4" || stop !== "0" : ext !== "m4s" || Number(stop) <= end)) {
          throw invalid();
        }
        if (!init) {
          const seconds = Number(items[i - 1].match(/^#EXTINF:([\d.]+),/)?.[1]);
          if (!(seconds > 0)) throw invalid();
          duration += seconds;
        }
        end = Number(stop);
        parts.push(url);
      }
      if (!end || Math.abs(end / 1000 - duration) > 0.25) throw invalid();
      return { parts, duration };
    }

    const selected = select(await lines(media.url, request));
    const video = await track(selected.video, false);
    const audio = selected.audio && await track(selected.audio, true);
    if (audio && Math.abs(audio.duration - video.duration) > 0.5) throw invalid();
    return { video: video.parts, audio: audio?.parts ?? [], duration: video.duration };
  }

  return { plan, initialization };
})();
