const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  Notification,
  dialog,
  nativeTheme,
  net,
  powerMonitor,
  powerSaveBlocker,
  shell,
  systemPreferences,
} = require("electron");
const fs = require("node:fs"),
  path = require("node:path");
const { status, ask, find, planLeft } = require("./agents.cjs");
const { applier } = require("./apply.cjs");
const { assistant } = require("./assist.cjs");
const { boards } = require("./boards.cjs");
const simplify = require("./simplify.cjs");
const { speech } = require("./speech.cjs");
const { updater } = require("./updates.cjs");
const { phones } = require("./phone.cjs");
const { phoneRelay } = require("../package.json");
const childProcess = require("node:child_process");

const mac = process.platform === "darwin";

const findChrome = () =>
  (mac
    ? ["/Applications", path.join(app.getPath("home"), "Applications")].map(
        (base) =>
          path.join(base, "Google Chrome.app/Contents/MacOS/Google Chrome"),
      )
    : [
        process.env.LOCALAPPDATA,
        process.env.ProgramFiles,
        process.env["ProgramFiles(x86)"],
      ]
        .filter(Boolean)
        .map((base) =>
          path.join(base, "Google", "Chrome", "Application", "chrome.exe"),
        )
  ).find((file) => fs.existsSync(file));

const quiet = (file, args) =>
  new Promise((resolve) =>
    childProcess.execFile(file, args, { windowsHide: true }, (e, out) =>
      resolve(e ? "" : String(out)),
    ),
  );
// Claude works through an extension, which only answers while Chrome is open.
async function wakeChrome() {
  const chrome = findChrome();
  if (!chrome) return;
  const running = mac
    ? await quiet("/usr/bin/pgrep", ["-x", "Google Chrome"])
    : /chrome\.exe/i.test(
        await quiet(
          path.join(process.env.SystemRoot, "System32", "tasklist.exe"),
          ["/FI", "IMAGENAME eq chrome.exe", "/NH"],
        ),
      );
  if (running) return;
  if (mac) await quiet("/usr/bin/open", ["-g", "-b", "com.google.Chrome"]);
  else
    childProcess
      .spawn(chrome, [], { detached: true, stdio: "ignore" })
      .on("error", () => {})
      .unref();
  // The extension needs a moment to connect.
  await new Promise((resolve) => setTimeout(resolve, 8000));
}
async function openChrome(url) {
  if (mac)
    return new Promise((resolve) => {
      childProcess
        .spawn("/usr/bin/open", ["-b", "com.google.Chrome", url], {
          stdio: "ignore",
        })
        .once("error", () => resolve("failed"))
        .once("close", (code) => resolve(code === 0 || "missing"));
    });
  const chrome = findChrome();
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
// A sleeping computer stops an agent halfway through a form. The screen may
// still turn off, and closing a laptop still puts it to sleep.
let working = 0,
  blocker;
async function stayAwake(work) {
  if (!working++) blocker = powerSaveBlocker.start("prevent-app-suspension");
  try {
    return await work();
  } finally {
    if (!--working) powerSaveBlocker.stop(blocker);
  }
}
const { keySaved, workspace, restore } = require("./storage.cjs");
app.setName("RayJobPrep");
// Data stays in the folder the app used before it was renamed.
if (!mac && !app.commandLine.hasSwitch("user-data-dir"))
  app.setPath("userData", path.join(app.getPath("appData"), "Ray Prep"));
// "exit" and not "quit", which would save this copy's own key over the one that
// the open app uses.
if (!app.requestSingleInstanceLock()) app.exit();
else
  app.whenReady().then(() => {
    const dir = app.getPath("userData");
    let store;
    try {
      store = workspace(dir);
    } catch {
      dialog.showErrorBox(
        "Storage unavailable",
        "Encryption is unavailable on this computer. Your workspace has not been changed.",
      );
      app.quit();
      return;
    }
    // Closing saves a new key at once, so start again before anything is stored.
    // Tests start with an empty folder each time and would all do this.
    const tries = Number(app.commandLine.getSwitchValue("key-try"));
    if (
      !mac &&
      (!app.commandLine.hasSwitch("use-mock-keychain") ||
        process.env.RAY_TEST_FIRST_START) &&
      tries < 3 &&
      !keySaved(dir)
    ) {
      const args = process.argv.slice(1).filter((x) => !/^--key-try/.test(x));
      app.relaunch({ args: [...args, "--key-try=" + (tries + 1)] });
      return app.quit();
    }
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
      // Narrow enough to sit beside the browser while applying.
      minWidth: 400,
      minHeight: 560,
      icon: path.join(__dirname, "icon.ico"),
      backgroundColor: "#07080a",
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        sandbox: true,
      },
    });
    // On a Mac, copy, paste and quit shortcuts only work through the menu.
    Menu.setApplicationMenu(
      mac
        ? Menu.buildFromTemplate([
            { role: "appMenu" },
            { role: "editMenu" },
            {
              label: "View",
              submenu: [
                { role: "resetZoom" },
                { role: "zoomIn" },
                { role: "zoomOut" },
              ],
            },
            { role: "windowMenu" },
          ])
        : null,
    );
    // Zoom shortcuts normally come from the menu, which Windows does not have.
    if (!mac)
      win.webContents.on("before-input-event", (event, input) => {
        if (input.type !== "keyDown" || !input.control || input.alt) return;
        const step = { "=": 0.5, "+": 0.5, "-": -0.5 }[input.key];
        if (!step && input.key !== "0") return;
        const level = step ? win.webContents.getZoomLevel() + step : 0;
        win.webContents.setZoomLevel(Math.min(4, Math.max(-2, level)));
        event.preventDefault();
      });
    app.on("second-instance", () => {
      win.restore();
      win.focus();
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    // Automated runs never contact GitHub. They can name a stand-in instead.
    const automated = app.commandLine.hasSwitch("use-mock-keychain");
    // The page may copy text and hear the microphone. Never a camera or screen.
    const allowed = (contents, permission, details, kinds) =>
      permission === "clipboard-sanitized-write" ||
      (permission === "media" &&
        contents === win.webContents &&
        details.isMainFrame &&
        kinds?.length > 0 &&
        kinds.every((kind) => kind === "audio"));
    win.webContents.session.setPermissionCheckHandler(
      (contents, permission, _, details) =>
        allowed(contents, permission, details, [details.mediaType]),
    );
    win.webContents.session.setPermissionRequestHandler(
      async (contents, permission, cb, details) => {
        const yes = allowed(contents, permission, details, details.mediaTypes);
        // A Mac also asks the person, once.
        cb(
          yes && mac && permission === "media" && !automated
            ? await systemPreferences
                .askForMediaAccess("microphone")
                .catch(() => false)
            : yes,
        );
      },
    );

    let tidy = false;
    ipcMain.handle("load", () => {
      const loaded = store.load();
      if (!tidy) store.tidyShots(loaded.current, loaded.previous);
      tidy = true;
      return loaded;
    });
    ipcMain.handle("save", (_, data) => store.save(data));
    // The renderer cannot wait for a promise while closing the window.
    ipcMain.on("flush", (event, data) => {
      try {
        store.save(data);
        event.returnValue = true;
      } catch {
        event.returnValue = false;
      }
    });
    win.webContents.on("will-prevent-unload", (event) => {
      const action = dialog.showMessageBoxSync(win, {
        type: "warning",
        title: "Unsaved changes",
        message: "RayJobPrep couldn't save your latest changes.",
        detail:
          "Stay in RayJobPrep to export a backup, or close and lose unsaved changes.",
        buttons: ["Stay open", "Discard changes and close"],
        defaultId: 0,
        cancelId: 0,
      });
      if (action === 1) event.preventDefault();
    });
    ipcMain.handle("replaceWorkspace", (_, current, replacement) =>
      store.replaceWorkspace(current, replacement),
    );
    ipcMain.handle("beforeRestore", () => store.beforeRestore());
    ipcMain.handle("saveResume", (_, value) => store.saveResume(value));
    ipcMain.handle("loadResume", () => store.loadResume());
    ipcMain.handle("saveShots", (_, id, images) => store.saveShots(id, images));
    ipcMain.handle("loadShots", (_, id) => store.loadShots(id));
    ipcMain.handle("quarantine", () => store.quarantine());
    ipcMain.handle("restore", (_, bytes) => restore(bytes));
    ipcMain.handle("export", async (_, data, portable = false) => {
      const { filePath } = await dialog.showSaveDialog(win, {
        defaultPath: portable
          ? "rayjobprep-plaintext.json"
          : "rayjobprep-backup.rjp",
      });
      if (filePath) store.exportTo(filePath, data, portable === true);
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
    const updates = updater({
      fetch: (...args) => net.fetch(...args),
      version: app.getVersion(),
      online: () => automated || net.isOnline(),
      ...(automated && { url: process.env.RAY_TEST_RELEASES ?? "" }),
    });
    ipcMain.handle("updateReady", updates.ready);
    ipcMain.handle("updateCheck", updates.check);
    const openJobs = boards({
      fetch: (...args) => net.fetch(...args),
      ...(automated && {
        // "REAL" is for looking at the app by hand.
        base: process.env.RAY_TEST_BOARDS?.replace(/^REAL$/, ""),
        off: !process.env.RAY_TEST_BOARDS,
      }),
    });
    ipcMain.handle("jobSearch", (_, want) => openJobs.search(want));
    ipcMain.handle("jobLook", (_, link) => openJobs.look(link));
    // Automated runs only download from a stand-in, described in this variable.
    const voice = speech({
      dir,
      fetch: (...args) => net.fetch(...args),
      ...(automated && {
        source: JSON.parse(
          process.env.RAY_TEST_SPEECH ?? '{"files":[{"name":"none","size":1}]}',
        ),
      }),
    });
    ipcMain.handle("speech", voice.state);
    ipcMain.handle("speechGet", () =>
      voice.get((part) => {
        if (!win.isDestroyed()) win.webContents.send("speechProgress", part);
      }),
    );
    ipcMain.handle("speechCancel", voice.cancel);
    ipcMain.handle("speechLoad", voice.load);
    ipcMain.handle("speechRemove", voice.remove);
    // What applying in everyday Chrome needs. Chrome keeps each extension in a
    // folder named after it, inside every profile that has it.
    ipcMain.handle("assistReady", () => {
      const root = mac
        ? path.join(
            app.getPath("home"),
            "Library/Application Support/Google/Chrome",
          )
        : path.join(process.env.LOCALAPPDATA ?? "", "Google/Chrome/User Data");
      let profiles = [];
      try {
        profiles = fs.readdirSync(root);
      } catch {
        // Chrome has never been opened here.
      }
      const has = (id) =>
        profiles.some((p) =>
          fs.existsSync(path.join(root, p, "Extensions", id)),
        );
      return {
        claude: !!find("claude"),
        chrome: !!findChrome(),
        helper: has("fcoeoabgfenejglbffodgkkbkcdhcgfn"),
        simplify: has("pbanhockgagggenencehbnadejlgchfc"),
      };
    });
    const applying = applier(dir, findChrome);
    app.on("before-quit", applying.close);
    const web = (link) =>
      ["https:", "http:"].includes(
        URL.canParse(link) ? new URL(link).protocol : "",
      );
    ipcMain.handle("applyInstalled", () => applying.installed());
    ipcMain.handle("applySetup", () => applying.setup());
    ipcMain.handle("applyStart", (_, link) =>
      web(link)
        ? applying.start(link)
        : { error: "Add a full job link that starts with https://" },
    );
    ipcMain.handle("applyResume", () => applying.resume());
    ipcMain.handle("applyFill", (_, answers, files, submit) =>
      applying.fill(answers, files, submit === true),
    );
    ipcMain.handle("cancel", (_, id) => tasks.get(id)?.abort());
    // Only for news that arrives while another window is in front.
    let notification;
    ipcMain.handle("notify", (_, text) => {
      if (
        typeof text !== "string" ||
        win.isFocused() ||
        !Notification.isSupported()
      )
        return false;
      notification?.close();
      notification = new Notification({
        title: "RayJobPrep",
        body: text.slice(0, 200),
      });
      notification.on("click", () => {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      });
      notification.show();
      win.flashFrame(true);
      return true;
    });
    ipcMain.handle("agents", status);
    // Automated runs never ask a real agent about someone's plan.
    ipcMain.handle("planLeft", (_, name) =>
      automated && !process.env.RAY_TEST_PLANS ? null : planLeft(name),
    );
    // Runs a step in its own temporary folder, and lets the page stop it.
    async function task(id, step) {
      // A renderer ID is only a cancellation handle. Never use it as a path.
      if (
        typeof id !== "string" ||
        !/^[a-f0-9-]{36}$/.test(id) ||
        tasks.has(id)
      )
        return { error: "Invalid session." };
      const controller = new AbortController();
      tasks.set(id, controller);
      try {
        const root = path.join(dir, "agent-sessions");
        fs.mkdirSync(root, { recursive: true });
        const cwd = fs.mkdtempSync(
          path.join(
            root,
            "rayjobprep-" + require("node:crypto").randomUUID() + "-",
          ),
        );
        return await stayAwake(() => step(cwd, controller.signal)).finally(
          () => {
            try {
              fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
            } catch {
              // A helper may still hold it. Losing the result would be worse: an
              // application that was sent would look as if it was not. The next
              // start clears this folder.
            }
          },
        );
      } catch (e) {
        return { error: e.message, usage: e.usage, limit: e.limit };
      } finally {
        tasks.delete(id);
      }
    }
    ipcMain.handle("model", (_, config, id, messages, web) =>
      task(id, (cwd, signal) =>
        ask(config, messages, cwd, signal, web === true, (progress) => {
          if (!win.isDestroyed())
            win.webContents.send("progress", id, progress);
        }),
      ),
    );
    const assist = assistant(
      path.join(dir, "agent-sessions"),
      (id, progress) => {
        if (!win.isDestroyed()) win.webContents.send("progress", id, progress);
      },
    );
    app.on("before-quit", assist.close);
    // Automated runs use a stand-in and must not open anyone's Chrome.
    const awake =
      (run) =>
      async (_, ...args) => {
        if (!automated || process.env.RAY_TEST_CHROME) await wakeChrome();
        return stayAwake(() => run(...args));
      };
    ipcMain.handle("assistFind", awake(assist.find));
    ipcMain.handle("assistFill", awake(assist.fill));
    ipcMain.handle("assistResume", (_, id) =>
      stayAwake(() => assist.resume(id)),
    );
    ipcMain.handle("assistSubmit", (_, ...args) =>
      stayAwake(() => assist.submit(...args)),
    );
    ipcMain.handle("assistStop", (_, id) => assist.stop(id));
    ipcMain.handle("simplifyStatus", () =>
      simplify.status().catch(() => "failed"),
    );
    ipcMain.handle("simplifyConnect", (_, id) =>
      task(id, async (cwd, signal) => ({
        status: await simplify.connect(signal, findChrome()),
      })),
    );
    ipcMain.handle("simplify", (_, step, input, config, id) =>
      task(id, (cwd, signal) =>
        simplify.ask(step, input ?? {}, config, cwd, signal),
      ),
    );
    // The computer has to stay awake for a phone to reach it.
    let blocker = null;
    const phone = phones({
      dir,
      // Automated runs never contact the real relay.
      relay: automated
        ? process.env.RAY_PHONE_RELAY
        : (!app.isPackaged && process.env.RAY_PHONE_RELAY) || phoneRelay,
      emit: (name, value) => {
        if (!win.isDestroyed()) win.webContents.send(name, value);
      },
      awake(on) {
        if (on) blocker ??= powerSaveBlocker.start("prevent-app-suspension");
        else if (blocker !== null) {
          powerSaveBlocker.stop(blocker);
          blocker = null;
        }
      },
    });
    powerMonitor.on("resume", phone.wake);
    app.on("before-quit", phone.close);
    ipcMain.handle("phones", phone.start);
    ipcMain.handle("phoneApprove", (_, number) => phone.approve(number));
    ipcMain.handle("phonePair", () =>
      phone.pair().catch((e) => ({ error: e.message })),
    );
    ipcMain.handle("phoneUnpair", phone.unpair);
    ipcMain.handle("phoneRemove", (_, id) => phone.remove(id));
    ipcMain.handle("phoneSend", (_, to, message) => phone.send(to, message));
    // A Mac can wait for a keychain answer before this. Electron's network process
    // gives up meanwhile and restarts, which can lose the page and leave the
    // window black. So ask again until the page arrives.
    let again;
    const open = (wait) => {
      if (win.isDestroyed()) return;
      again = setTimeout(open, wait, wait * 2);
      // Asking again ends the first try with an error.
      win.loadFile(path.join(__dirname, "index.html")).catch(() => {});
    };
    win.webContents.once("did-navigate", () => clearTimeout(again));
    open(3000);
  });
app.on("window-all-closed", () => app.quit());
// Quitting from the menu skips window-all-closed, so stop running agents here.
app.on("will-quit", () => {
  for (const controller of tasks.values()) controller.abort();
});
