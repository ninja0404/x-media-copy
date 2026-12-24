const status = document.querySelector("output");
document.querySelector("small").textContent = "v" + chrome.runtime.getManifest().version;

chrome.runtime.sendNativeMessage("local.x_media_copy", { action: "ping" }).then(reply => {
  if (!reply.ok) throw new Error(reply.error);
  if (!reply.hls) {
    status.textContent = "需更新助手";
    status.className = "error";
    document.querySelector("p").textContent = "请安装新版 Mac 助手以复制分段视频。";
    return;
  }
  status.textContent = "已就绪";
  status.className = "ok";
}).catch(() => {
  status.textContent = "助手未连接";
  status.className = "error";
  document.querySelector("p").textContent = "请打开 X 媒体复制的 .pkg 安装包，安装后重新打开扩展。";
});
