const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  dialog,
  nativeTheme,
  shell,
} = require("electron");
const fs = require("node:fs"),
  path = require("node:path");
const { status, ask } = require("./agents.cjs");
const childProcess = require("node:child_process");

async function openChrome(url) {
  const chrome = [
    process.env.LOCALAPPDATA,
    process.env.ProgramFiles,
    process.env["ProgramFiles(x86)"],
  ]
    .filter(Boolean)
    .map((base) =>
      path.join(base, "Google", "Chrome", "Application", "chrome.exe"),
    )
    .find((file) => fs.existsSync(file));
  if (!chrome) return "missing";
  try {
    // Let Chrome select its normal profile so installed extensions are available.
    const child = childProcess.spawn(chrome, [url], {
      detached: true,
      stdio: "ignore",
    });
    return await new Promise((resolve) => {
      child.once("error", () => resolve("failed"));
      child.once("spawn", () => {
        child.unref();
        resolve(true);
      });
    });
  } catch {
    return "failed";
  }
}
const tasks = new Map();
const read = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};
app.setName("RayJobPrep");
// Data stays in the folder the app used before it was renamed.
if (!app.commandLine.hasSwitch("user-data-dir"))
  app.setPath("userData", path.join(app.getPath("appData"), "Ray Prep"));
if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(() => {
    const dir = app.getPath("userData");
    const file = path.join(dir, "workspace.json"),
      previous = path.join(dir, "workspace.previous.json");
    let kept = false;
    nativeTheme.themeSource = "dark";
    // Clear folders left behind if the app closed during a session.
    fs.rmSync(path.join(dir, "agent-sessions"), {
      recursive: true,
      force: true,
      maxRetries: 5,
    });
    const win = new BrowserWindow({
      width: 1340,
      height: 880,
      minWidth: 990,
      minHeight: 680,
      backgroundColor: "#07080a",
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
    ipcMain.handle("load", () => ({
      exists: fs.existsSync(file),
      current: read(file),
      previous: read(previous),
    }));
    ipcMain.handle("quarantine", () => {
      const name = "workspace-damaged-" + Date.now() + ".json";
      fs.renameSync(file, path.join(dir, name));
      return name;
    });
    ipcMain.handle("save", (_, data) => {
      // Keep the last good file from before this launch as a fallback.
      if (!kept && fs.existsSync(file)) fs.copyFileSync(file, previous);
      kept = true;
      fs.writeFileSync(file + ".tmp", JSON.stringify(data));
      fs.renameSync(file + ".tmp", file);
    });
    ipcMain.handle("export", async (_, data) => {
      const { filePath } = await dialog.showSaveDialog(win, {
        defaultPath: "rayjobprep-backup.json",
      });
      if (filePath) fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
      return !!filePath;
    });
    ipcMain.handle("open", (_, link, browser) => {
      const url = URL.canParse(link) ? new URL(link) : null;
      if (!["https:", "http:"].includes(url?.protocol)) return false;
      if (browser === "chrome") return openChrome(url.href);
      return shell.openExternal(url.href).then(
        () => true,
        () => "failed",
      );
    });
    ipcMain.handle("cancel", (_, id) => tasks.get(id)?.abort());
    ipcMain.handle("agents", status);
    ipcMain.handle("model", async (_, config, id, messages) => {
      // The ID names a folder that is deleted afterwards, so it must be a plain UUID.
      if (!/^[a-f0-9-]{36}$/.test(id)) return { error: "Invalid session." };
      const controller = new AbortController();
      tasks.set(id, controller);
      try {
        const cwd = path.join(dir, "agent-sessions", id);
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
app.on("window-all-closed", () => {
  for (const controller of tasks.values()) controller.abort();
  app.quit();
});
