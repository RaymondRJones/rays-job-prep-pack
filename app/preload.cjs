const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("api", {
  system: process.platform + " " + process.getSystemVersion(),
  flush: (data) => ipcRenderer.sendSync("flush", data),
  onProgress: (show) =>
    ipcRenderer.on("progress", (_, id, progress) => show(id, progress)),
  onPhone: (name, run) => {
    if (!["phones", "phoneAsk"].includes(name)) return;
    ipcRenderer.on(name, (_, value) => run(value));
  },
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
      "updateReady",
      "updateCheck",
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
      "phones",
      "phonePair",
      "phoneApprove",
      "phoneUnpair",
      "phoneRemove",
      "phoneSend",
    ].map((key) => [key, (...args) => ipcRenderer.invoke(key, ...args)]),
  ),
});
