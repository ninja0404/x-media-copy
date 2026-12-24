const status = document.querySelector("output");

chrome.runtime.sendNativeMessage("local.x_media_copy", { action: "ping" }).then(reply => {
  if (!reply.ok) throw new Error(reply.error);
  status.textContent = "已就绪";
  status.className = "ok";
}).catch(() => {
  status.textContent = "助手未连接";
  status.className = "error";
  document.querySelector("p").textContent = "请打开 X 媒体复制的 .pkg 安装包，安装后重新打开扩展。";
});
