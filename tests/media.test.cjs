const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const manifest = require("../extension/manifest.json");
require("../extension/media.js");

const pbs = "https://pbs.twimg.com/";
const cdn = "https://video.twimg.com/";
const poster = pbs + "ext_tw_video_thumb/42/pu/img/Preview.jpg";
const low = cdn + "ext_tw_video/42/pu/vid/320x180/L.mp4?tag=1";
const high = cdn + "ext_tw_video/42/pu/vid/avc1/1280x720/H.mp4?tag=2";
const gif = cdn + "tweet_video/clip_1.mp4";

test("开发扩展 ID 和本机授权一致", () => {
  const hex = createHash("sha256").update(Buffer.from(manifest.key, "base64")).digest("hex");
  assert.equal(hex.slice(0, 32).replace(/./g, c => String.fromCharCode(97 + parseInt(c, 16))), "fmofbpelabmkegjgoljnhmdnddapmcgm");
});

test("原尺寸照片使用推文记录的格式，多图按媒体编号区分", () => {
  const index = new XMedia.Index();
  index.add({ type: "photo", poster: pbs + "media/Ab-c.png", link: "https://x.com/user/status/123/photo/6" });
  assert.equal(index.find({ link: "/user/status/123/photo/6" }).id, "Ab-c");
  assert.equal(index.find({ poster: pbs + "media/Ab-c?format=webp&name=small" }).url, pbs + "media/Ab-c?format=png&name=orig");
  assert.equal(index.find({ poster: pbs + "media/Other.jpg:large" }).url, pbs + "media/Other?format=jpg&name=orig");
  assert.equal(index.find({ poster: pbs + "profile_images/avatar.jpg" }), undefined);
});

test("排除分片和其他视频，选择当前封面对应的最高码率 MP4", () => {
  const index = new XMedia.Index();
  index.add({ type: "video", poster, link: "https://x.com/test/status/99/video/2", variants: [
    { url: low, bitrate: 400 }, { url: high, bitrate: 2400 },
    { url: high.replace("/42/", "/51/"), bitrate: 5000 },
    { url: high.replace(".mp4", ".m3u8"), bitrate: 6000 }
  ] });
  assert.equal(index.find({ poster: poster + "?name=small", src: "blob:https://x.com/player" }).url, high);
  assert.equal(index.find({ link: "/test/status/99/video/2" }).url, high);
  assert.equal(index.find({ link: "/test/status/99/video/1" }), undefined);
  assert.equal(index.find({ poster: poster.replace("/42/", "/51/"), src: low }), undefined);
  assert.equal(index.find({ src: cdn + "amplify_video/52/vid/avc1/480x360/xyz.mp4" }).kind, "video");
});

test("GIF 海报和实际 MP4 地址都能识别，普通 MP4 不转码", () => {
  const index = new XMedia.Index();
  assert.equal(index.find({ poster: pbs + "tweet_video_thumb/clip_1?format=jpg" }).url, gif);
  assert.equal(index.find({ src: gif }).kind, "gif");
  assert.equal(index.find({ src: low }).kind, "video");
  index.add({ type: "animated_gif", poster, variants: [{ url: low }] });
  assert.equal(index.find({ poster }).kind, "gif");
});

test("没有可复制的视频时不会把静态封面当成视频", () => {
  const index = new XMedia.Index();
  const cover = pbs + "media/cover.jpg";
  index.add({ type: "photo", poster: cover });
  assert.equal(index.find({ poster: cover, src: "blob:https://x.com/abc", isVideo: true }), undefined);
  assert.equal(index.find({ poster: cover, src: high, isVideo: true }).url, high);
  assert.equal(index.find({ poster: cover }).kind, "photo");
});

test("非媒体地址、伪造域名、非原图、凭据、片段均被拒绝", () => {
  const original = pbs + "media/SAMPLE?format=png&name=orig";
  assert.equal(XMedia.validate({ kind: "photo", url: original }).id, "SAMPLE");
  for (const value of [null, {}, 1, "blob:https://x.com/123", "file:///tmp/sample",
    original.replace("https:", "http:"), original.replace("orig", "small"), original.replace("pbs", "test@pbs"),
    original.replace("com/", "com.example/"), original.replace("media", "profile_images"),
    cdn + "amplify_video/42/vid/avc1/0/0/1280x720/init.mp4?tag=17",
    high.replace("vid/", "pl/"), high.replace(".mp4", ".m3u8"), high.replace(".mp4", ".m4s")]) {
    for (const kind of ["video", "gif", "photo"]) assert.equal(XMedia.validate({ kind, url: value }), undefined);
  }
  assert.equal(XMedia.validate({ kind: "video", url: original }), undefined);
});
