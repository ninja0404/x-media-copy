const status = document.querySelector("output");

chrome.runtime.sendNativeMessage("local.x_media_copy", { action: "ping" }).then(reply => {
  if (!reply.ok) throw new Error(reply.error);
  status.textContent = "已就绪";
  status.className = "ok";
}).catch(() => {
  status.textContent = "助手未连接";
  status.className = "error";
  document.querySelector("p").textContent = "请在 Mac 上运行项目里的 install.command，然后重新打开扩展。";
});
