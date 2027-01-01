// Quitting while an AI tool works, and keeping the computer awake meanwhile.
// The agent is a stand-in that never finishes by itself.
import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-quit-"));
const bin = path.join(tmp, "bin"),
  started = path.join(tmp, "pid");
fs.mkdirSync(bin);
fs.writeFileSync(
  path.join(bin, "fake.cjs"),
  `require("fs").writeFileSync(${JSON.stringify(started)},String(process.pid));setTimeout(()=>{},60000)`,
);
const windows = process.platform === "win32";
const fake = `"${process.execPath}" "${path.join(bin, "fake.cjs")}"`;
fs.writeFileSync(
  path.join(bin, "claude" + (windows ? ".cmd" : "")),
  windows ? `@${fake} %*\r\n` : `#!/bin/sh\nexec ${fake} "$@"\n`,
  { mode: 0o755 },
);
const until = async (what, check) => {
  for (const end = Date.now() + 15000; Date.now() < end;) {
    if (await check()) return;
    await new Promise((next) => setTimeout(next, 50));
  }
  throw Error("Timed out: " + what);
};
const alive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
let app, pid;
try {
  app = await _electron.launch({
    args: [".", "--user-data-dir=" + tmp, "--use-mock-keychain"],
    env: {
      ...process.env,
      USERPROFILE: tmp,
      HOME: tmp,
      PATH: bin + path.delimiter + process.env.PATH,
    },
  });
  const p = await app.firstWindow();
  await p.waitForSelector("nav .active");
  await app.evaluate(({ powerSaveBlocker }) => {
    globalThis.awake = [];
    for (const name of ["start", "stop"]) {
      const real = powerSaveBlocker[name].bind(powerSaveBlocker);
      powerSaveBlocker[name] = (...args) => (awake.push(name), real(...args));
    }
  });
  const awake = () => app.evaluate(() => globalThis.awake.join(" "));
  const ask = () =>
    p.evaluate(() => {
      const id = crypto.randomUUID();
      void api.model({ provider: "Claude Code", model: "" }, id, [
        { role: "system", content: "Test" },
        { role: "user", content: "Test" },
      ]);
      return id;
    });
  const running = async () => {
    await until("the agent starts", () => fs.existsSync(started));
    await until("its number is written", () => {
      pid = Number(fs.readFileSync(started, "utf8"));
      return pid > 0;
    });
  };
  // Awake from the first tool until the last one ends.
  const ids = [await ask(), await ask()];
  await running();
  assert.equal(await awake(), "start");
  await p.evaluate((id) => api.cancel(id), ids[0]);
  await p.evaluate((id) => api.cancel(id), ids[1]);
  await until("sleep is allowed again", async () =>
    (await awake()).endsWith("stop"),
  );
  assert.equal(await awake(), "start stop");

  // Quitting from the menu, which closes no window first.
  await until("the first agents end", () => !alive(pid));
  fs.rmSync(started);
  await ask();
  await running();
  assert.ok(alive(pid));
  const closed = app.waitForEvent("close");
  await app.evaluate(({ app }) => void setTimeout(() => app.quit()));
  await closed;
  app = null;
  await until("the agent ends with the app", () => !alive(pid));
  console.log("Quit tests passed");
} finally {
  await app?.close();
  if (pid && alive(pid)) process.kill(pid);
}
