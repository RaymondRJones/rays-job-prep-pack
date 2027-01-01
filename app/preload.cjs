const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("api", {
  flush: (data) => ipcRenderer.sendSync("flush", data),
  onProgress: (show) =>
    ipcRenderer.on("progress", (_, id, progress) => show(id, progress)),
  ...Object.fromEntries(
    [
      "load",
      "quarantine",
      "save",
      "export",
      "restore",
      "replaceWorkspace",
      "beforeRestore",
      "open",
      "agents",
      "model",
      "cancel",
      "notify",
      "applyInstalled",
      "applySetup",
      "applyStart",
      "applyResume",
      "applyFill",
      "saveResume",
      "loadResume",
      "simplifyStatus",
      "simplifyConnect",
      "simplify",
    ].map((key) => [key, (...args) => ipcRenderer.invoke(key, ...args)]),
  ),
});
