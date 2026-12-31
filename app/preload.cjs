const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld(
  "api",
  Object.fromEntries(
    [
      "load",
      "quarantine",
      "save",
      "export",
      "restore",
      "open",
      "agents",
      "model",
      "cancel",
    ].map((key) => [key, (...args) => ipcRenderer.invoke(key, ...args)]),
  ),
);
