const { app, BrowserWindow, ipcMain, Menu, dialog } = require("electron");
const fs = require("node:fs"),
  path = require("node:path");
const { status, ask } = require("./agents.cjs");
const tasks = new Map();
app.setName("Ray Prep");
if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(() => {
    const file = path.join(app.getPath("userData"), "workspace.json");
    const win = new BrowserWindow({
      width: 1340,
      height: 880,
      minWidth: 990,
      minHeight: 680,
      backgroundColor: "#f8f9fc",
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        sandbox: true,
      },
    });
    Menu.setApplicationMenu(null);
    app.on("second-instance", () => {
      win.restore();
      win.focus();
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.webContents.session.setPermissionRequestHandler((_, permission, cb) =>
      cb(permission === "clipboard-sanitized-write"),
    );
    ipcMain.handle("load", () =>
      fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null,
    );
    ipcMain.handle("save", (_, data) => {
      fs.writeFileSync(file + ".tmp", JSON.stringify(data));
      fs.renameSync(file + ".tmp", file);
    });
    ipcMain.handle("export", async (_, data) => {
      const { filePath } = await dialog.showSaveDialog(win, {
        defaultPath: "ray-prep-backup.json",
      });
      if (filePath) fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
      return !!filePath;
    });
    ipcMain.handle("cancel", (_, id) => tasks.get(id)?.abort());
    ipcMain.handle("agents", status);
    ipcMain.handle("model", async (_, config, id, messages) => {
      const controller = new AbortController();
      tasks.set(id, controller);
      try {
        const cwd = path.join(app.getPath("userData"), "agent-sessions", id);
        return await ask(config, messages, cwd, controller.signal).finally(() =>
          fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }),
        );
      } catch (e) {
        return { error: e.message };
      } finally {
        tasks.delete(id);
      }
    });
    win.loadFile(path.join(__dirname, "index.html"));
  });
app.on("window-all-closed", () => app.quit());
