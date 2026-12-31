const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld(
  "api",
  Object.fromEntries(
    ["load", "save", "export", "agents", "model", "cancel"].map((key) => [
      key,
      (...args) => ipcRenderer.invoke(key, ...args),
    ]),
  ),
);
