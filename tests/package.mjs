import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const version = JSON.parse(readFileSync("package.json")).version;
const pkg = resolve("dist", "X-Media-Copy-" + version + "-macOS.pkg");
const tmp = mkdtempSync(join(tmpdir(), "xmc-package-"));
const home = join(tmp, "测试 用户");
const support = join(home, "Library/Application Support");
const app = join(support, "X Media Copy");
const binary = join(app, "clipboard");
const component = join(tmp, "expanded/component.pkg");
const env = { HOME: home, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" };

try {
  assert.equal(execFileSync("installer", ["-dominfo", "-pkg", pkg]).toString().trim(), "CurrentUserHomeDirectory");
  const toc = join(tmp, "contents.xml");
  execFileSync("xar", ["-f", pkg, "--dump-toc=" + toc]);
  assert.ok(!/<user>(?!root<)|<uid>(?!0<)|<ea>/.test(readFileSync(toc, "utf8")), "安装包不能带入本机用户或扩展属性");
  execFileSync("pkgutil", ["--expand-full", pkg, join(tmp, "expanded")]);
  assert.match(readFileSync(join(component, "PackageInfo"), "utf8"), /install-location="\/Library\/Application Support\/X Media Copy"/);
  mkdirSync(support, { recursive: true });
  renameSync(join(component, "Payload"), app);
  const manifest = JSON.parse(readFileSync(join(app, "extension/manifest.json")));
  assert.equal(manifest.version, version);
  for (const file of [...manifest.content_scripts.flatMap(script => script.js), manifest.background.service_worker,
    "hls.js", manifest.action.default_popup, "popup.js", ...Object.values(manifest.icons)]) {
    assert.deepEqual(readFileSync(join(app, "extension", file)), readFileSync(join("extension", file)));
  }

  const register = join(component, "Scripts/postinstall");
  execFileSync(register, [], { env });
  execFileSync(register, [], { env });
  const host = JSON.parse(readFileSync(join(support, "Google/Chrome/NativeMessagingHosts/local.x_media_copy.json")));
  assert.equal(host.path, binary);
  assert.deepEqual(host.allowed_origins, ["chrome-extension://fmofbpelabmkegjgoljnhmdnddapmcgm/"]);
  execFileSync("codesign", ["--verify", "--strict", "--all-architectures", binary]);
  const architectures = execFileSync("lipo", ["-archs", binary], { encoding: "utf8" });
  assert.deepEqual(architectures.trim().split(/\s+/).sort(), ["arm64", "x86_64"]);
  const dependencies = execFileSync("otool", ["-arch", "all", "-L", binary], { encoding: "utf8" });
  const libraries = dependencies.split("\n").filter(line => line.startsWith("\t"));
  assert.ok(libraries.length);
  for (const lib of libraries) {
    assert.match(lib, /^\t\/(System\/Library|usr\/lib)\//);
  }
  const ping = Buffer.from(JSON.stringify({ action: "ping" }));
  const header = Buffer.alloc(4);
  header.writeUInt32LE(ping.length);
  const reply = execFileSync(host.path, [], { env, input: Buffer.concat([header, ping]) });
  assert.equal(reply.readUInt32LE(), reply.length - 4);
  assert.deepEqual(JSON.parse(reply.subarray(4)), { ok: true, hls: true });
  console.log("通过当前用户安装范围、扩展文件、重复注册、双架构、系统依赖和助手握手验证。");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
