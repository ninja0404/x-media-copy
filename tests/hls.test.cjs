const { test } = require("node:test");
const assert = require("node:assert/strict");
require("../extension/media.js");
require("../extension/hls.js");

const origin = "https://video.twimg.com";
const base = "/amplify_video/910/";
const master = origin + base + "pl/stream.m3u8?tag=29";
const poster = "https://pbs.twimg.com/amplify_video_thumb/910/img/ad.jpg";
const video = base + "pl/avc1/1920x1080/main.m3u8";
const audio = base + "pl/mp4a/128000/main.m3u8";
const playlist = [
  "#EXTM3U",
  '#EXT-X-MEDIA:NAME="Audio",TYPE=AUDIO,GROUP-ID="audio-128",URI="' + audio + '"',
  '#EXT-X-STREAM-INF:BANDWIDTH=310000,CODECS="avc1.4d4015",RESOLUTION=480x270',
  base + "pl/avc1/480x270/low.m3u8",
  '#EXT-X-STREAM-INF:BANDWIDTH=5200000,RESOLUTION=1920x1080,CODECS="mp4a.40.2,avc1.640032",AUDIO="audio-128"',
  video
].join("\n");

function track(prefix, format) {
  return [
    "#EXTM3U", "#EXT-X-PLAYLIST-TYPE:VOD",
    '#EXT-X-MAP:URI="' + base + prefix + '/0/0/' + format + '/init.mp4"',
    "#EXTINF:3.000,", base + prefix + "/0/3000/" + format + "/first.m4s",
    "#EXTINF:1.500,", base + prefix + "/3000/4500/" + format + "/last.m4s",
    "#EXT-X-ENDLIST"
  ].join("\r\n");
}

const picture = track("vid/avc1", "1920x1080");
const sound = track("aud/mp4a", "128000");

function plan(top = playlist, visual = picture, audioText = sound) {
  const manifests = new Map([[master, top], [origin + video, visual], [origin + audio, audioText]]);
  return XHls.plan(XMedia.validate({kind: "video", url: master}), async url => {
    assert.ok(manifests.has(url), "不应访问 " + url);
    return new Response(manifests.get(url));
  });
}

test("主播放清单按封面编号匹配，完整 MP4 始终优先", () => {
  const index = new XMedia.Index();
  const player = { poster, src: "blob:https://x.com/player", isVideo: true };
  index.addStream(master.replace("/910/", "/911/"));
  assert.equal(index.find(player), undefined);
  index.addStream(master);
  assert.equal(index.find(player).url, master);
  assert.equal(XMedia.validate(index.find(player)).hls, true);
  const mp4 = origin + base + "vid/avc1/1280x720/clip.mp4";
  assert.equal(index.find({ ...player, src: mp4 }).url, mp4);
  index.add({ poster, type: "video", variants: [{url: mp4}, {url: master}] });
  index.addStream(master);
  assert.equal(index.find(player).url, mp4);
  const other = new XMedia.Index();
  other.add({ poster, type: "video", variants: [{url: master}] });
  assert.equal(other.find(player).url, master);
  assert.equal(XMedia.validate({ kind: "gif", url: master }), undefined);
  for (const url of [origin + video, origin + audio, master.replace("video.", "evil."), master.replace("pl/", "vid/")]) {
    assert.equal(XMedia.validate({ kind: "video", url }), undefined);
  }
});

test("最高画质与同组音轨按初始化段、时间顺序组装，支持无声视频", async () => {
  const chosen = await plan();
  assert.equal(chosen.duration, 4.5);
  assert.equal(chosen.video.length, 3);
  assert.equal(chosen.audio.length, 3);
  assert.ok(chosen.video[0].endsWith("/0/0/1920x1080/init.mp4"));
  assert.ok(chosen.audio.at(-1).endsWith("/3000/4500/128000/last.m4s"));
  const silent = await plan(playlist.split("\n").filter(s => !s.startsWith("#EXT-X-MEDIA:")).join("\n")
    .replace('mp4a.40.2,', '').replace(',AUDIO="audio-128"', ''));
  assert.equal(silent.audio.length, 0);
});

test("拒绝跨域、跨视频、缺失音轨、加密、断档和未结束的播放清单", async () => {
  for (const top of [playlist.replace(video, "https://example.org" + video), playlist.replace(video, video.replace("910", "911")),
    playlist.replace(audio, "https://user@video.twimg.com" + audio), playlist.replace('AUDIO="audio-128"', 'AUDIO="missing"')]) {
    await assert.rejects(plan(top), {name: "Error"});
  }
  for (const bad of [picture.replace("#EXT-X-ENDLIST", ""), picture.replace("#EXTINF:", "#EXT-X-KEY:METHOD=AES-128\n#EXTINF:"),
    picture.replace("/3000/4500/", "/3200/4500/"), picture.replace("first.m4s","segment.ts"),
    picture.replace("/910/", "/921/"), picture.replace("#EXTINF:", "#EXT-X-DISCONTINUITY\n#EXTINF:"),
    picture.replace(base, "https://example.org" + base)]) {
    await assert.rejects(plan(playlist, bad), {name: "Error"});
  }
  await assert.rejects(plan(playlist, picture, sound.replace("#EXT-X-ENDLIST", "")), {name: "Error"});
});

test("初始化段只清除 mdhd 的重复时长，兼容两个版本并拒绝越界长度", async () => {
  function box(type, body) {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(body.length + 8);
    header.write(type, 4);
    return Buffer.concat([header, body]);
  }
  for (const version of [0, 1]) {
    const header = Buffer.alloc(version ? 36 : 24, 33);
    header[0] = version;
    const wrap = () => box("moov", box("trak", box("mdia", box("mdhd", header))));
    const bytes = wrap();
    header.fill(0, version ? 24 : 16, version ? 32 : 20);
    assert.deepEqual(Buffer.from(await XHls.initialization(new Response(bytes))), wrap());
    bytes.writeUInt32BE(bytes.length + 1, 8);
    await assert.rejects(XHls.initialization(new Response(bytes)), /格式不支持/);
  }
  await assert.rejects(XHls.initialization(new Response(Buffer.alloc(1024 * 1024 + 1))), /格式不支持/);
});
