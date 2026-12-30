globalThis.XMedia = (() => {
  function cdn(value, host) {
    if (typeof value !== "string" || value.length > 8192 || !URL.canParse(value)) return;
    const url = new URL(value);
    if (url.origin === "https://" + host + ".twimg.com" && !url.username && !url.password) return url;
  }

  function preview(value) {
    const url = cdn(value, "pbs");
    if (!url) return;
    const photo = url.pathname.match(/^\/media\/([\w-]+)(?:\.(\w+))?(?::\w+)?$/);
    if (photo) {
      const format = (photo[2] || url.searchParams.get("format") || "").toLowerCase();
      return { key: "photo:" + photo[1], id: photo[1], format, kind: "photo" };
    }
    const gif = url.pathname.match(/^\/tweet_video_thumb\/([\w-]+)(?:\.|$)/);
    if (gif) return { key: "gif:" + gif[1], id: gif[1], kind: "gif" };
    const movie = url.pathname.match(/^\/(ext_tw|amplify)_video_thumb\/(\d+)\//);
    if (movie) return { key: "video:" + movie[2], id: movie[2], kind: "video" };
  }

  function movie(value) {
    const url = cdn(value, "video");
    if (!url) return;
    const gif = url.pathname.match(/^\/tweet_video\/([\w-]+)\.mp4$/i);
    if (gif) return { kind: "gif", id: gif[1], url: url.href };
    const video = url.pathname.match(/^\/(?:ext_tw|amplify)_video\/(\d+)\/(?:pu\/)?vid\/[\w./-]+\.mp4$/i);
    const timedSegment = /\/\d+\/\d+\//.test(url.pathname);
    if (video && !timedSegment) return { kind: "video", id: video[1], url: url.href };
  }

  function photo(item) {
    const format = /^(png|jpg|jpeg|gif|avif|webp)$/.test(item.format) ? item.format : "jpg";
    return { kind: "photo", id: item.id, url: "https://pbs.twimg.com/media/" + item.id + "?format=" + format + "&name=orig" };
  }

  function playlist(value) {
    const url = cdn(value, "video");
    const match = url?.pathname.match(/^\/(?:ext_tw|amplify)_video\/(\d+)\/(?:pu\/)?pl\/[\w-]+\.m3u8$/);
    if (match && !url.hash) return { kind: "video", id: match[1], url: url.href, hls: true };
  }

  function validate(input) {
    if (!input) return;
    const item = preview(input.url);
    const result = item?.kind === "photo" ? photo(item) : movie(input.url) ?? playlist(input.url);
    if (!result || result.url !== input.url) return;
    if (input.kind === result.kind || (input.kind === "gif" && result.kind === "video" && !result.hls)) {
      return { ...result, kind: input.kind };
    }
  }

  function position(value) {
    if (typeof value !== "string") return;
    const match = value.match(/\/status\/(\d+)\/(?:photo|video)\/([1-9]\d*)(?:[/?#]|$)/);
    if (match) return match[1] + ":" + match[2];
  }

  class Index {
    #items = new Map();

    #remember(key, value) {
      this.#items.delete(key);
      this.#items.set(key, value);
      if (this.#items.size > 1600) this.#items.delete(this.#items.keys().next().value);
    }

    addStream(url) {
      const stream = playlist(url);
      if (stream) this.#remember("hls:" + stream.id, stream);
    }

    add(record) {
      const item = preview(record?.poster);
      if (!item) return;
      let media;
      if (record.type === "photo" && item.kind === "photo") {
        media = photo(item);
      } else if (Array.isArray(record.variants)) {
        if (record.type === "video") {
          for (const variant of record.variants) this.addStream(variant?.url);
        }
        const best = record.variants
          .map(variant => ({ file: movie(variant?.url), rate: Number(variant?.bitrate) || 0 }))
          .filter(({ file }) => file && (item.kind === "photo" || file.id === item.id))
          .sort((a, b) => b.rate - a.rate)[0];
        if (!best) return;
        media = best.file;
        if (record.type === "animated_gif") media.kind = "gif";
      }
      if (!media) return;
      this.#remember(item.key, media);
      const slot = position(record.link);
      if (slot) this.#remember(slot, media);
    }

    find({ poster, src, link, isVideo }) {
      const item = preview(poster);
      const direct = movie(src);
      const expectsMovie = isVideo || Boolean(direct);
      if (item) {
        const known = this.#items.get(item.key);
        if (known && !(expectsMovie && known.kind === "photo")) return known;
        if (item.kind === "photo" && !expectsMovie) return photo(item);
        if (item.kind === "gif") return movie("https://video.twimg.com/tweet_video/" + item.id + ".mp4");
      }
      const exact = direct ?? this.#items.get(position(link));
      if (exact && !(expectsMovie && exact.kind === "photo") &&
          (!item || item.kind === "photo" || item.id === exact.id)) return exact;
      if (item?.kind === "video") return this.#items.get("hls:" + item.id);
    }
  }

  return { Index, preview, movie, validate };
})();
