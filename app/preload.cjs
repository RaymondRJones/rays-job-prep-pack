const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("api", {
  flush: (data) => ipcRenderer.sendSync("flush", data),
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
    ].map((key) => [key, (...args) => ipcRenderer.invoke(key, ...args)]),
  ),
});
