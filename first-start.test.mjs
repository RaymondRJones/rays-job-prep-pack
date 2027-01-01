// A crash right after the first start must not lose anything. Only Windows keeps
// its key in a file that is written late. A Mac has the keychain.
import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

if (process.platform !== "win32") {
  console.log("First start tests are only for Windows");
  process.exit();
}
const electron = createRequire(import.meta.url)("electron");
const wait = (ms) => new Promise((next) => setTimeout(next, ms));
const powershell = (script) =>
  execFileSync("powershell", ["-NoProfile", "-Command", script], {
    encoding: "utf8",
  });
const encrypted = (file) =>
  fs.readFileSync(file).subarray(0, 13).toString() === "RayJobPrep:v1";

// Starts the app, ends it the moment the workspace is encrypted, and opens it
// again. "copies" are opened as well, like someone who clicks twice.
async function crash(copies) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-first-")),
    file = path.join(tmp, "workspace.json"),
    args = [".", "--user-data-dir=" + tmp, "--use-mock-keychain"];
  const job = {
    ...{ id: crypto.randomUUID(), name: "Engineer", company: "Globex" },
    ...{ status: "Saved", date: "2026-12-01", due: "", next: "", notes: "" },
    channel: "",
  };
  const real = { jobs: [job], people: [], drafts: {}, history: [] };
  Object.assign(real, { resume: "", profile: "", target: "" });
  fs.writeFileSync(
    file,
    JSON.stringify({ config: { provider: "", model: "" }, real }),
  );
  const open = () =>
    spawn(electron, args, {
      stdio: "ignore",
      env: { ...process.env, RAY_TEST_FIRST_START: "1" },
    });
  open();
  for (const after of copies) {
    await wait(after);
    open();
  }
  const end = Date.now() + 30000;
  while (!encrypted(file)) {
    if (Date.now() > end) {
      // Shows how far it came, which a plain timeout would hide.
      const running = powershell(
        `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${path.basename(tmp)}*' } | ForEach-Object { $_.ProcessId.ToString() + ' ' + $_.CommandLine }`,
      );
      assert.fail(
        `The app never opened.
${fs.readdirSync(tmp).join(" ")}
${running}`,
      );
    }
    await wait(20);
  }
  // Ends every copy and says which ones it found.
  const stop = () =>
    powershell(
      `Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.CommandLine -like '*${path.basename(tmp)}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $_.ProcessId }`,
    ).trim();
  // A busy computer takes a while to let go of the profile, and until then the
  // app cannot open again.
  const gone = Date.now() + 30000;
  while (stop() || fs.existsSync(path.join(tmp, "lockfile"))) {
    assert.ok(Date.now() < gone, "The crashed app is still running.");
    await wait(200);
  }
  const app = await _electron.launch({ args });
  try {
    const p = await app.firstWindow();
    await p.waitForSelector("nav .active");
    const { current } = await p.evaluate(() => api.load());
    assert.equal(current?.real.jobs[0]?.company, "Globex");
    assert.ok(!fs.readdirSync(tmp).some((name) => /damaged/.test(name)));
  } finally {
    await app.close();
  }
}
await crash([]);
await crash([300, 300, 300, 300]);
console.log("First start tests passed");
