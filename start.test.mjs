// The window must not stay black when the first request for the page is lost,
// as can happen on a Mac after a long wait for the keychain.
import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-start-"));
const lose = path.join(tmp, "lose.cjs");
fs.writeFileSync(
  lose,
  `const { BrowserWindow } = require("electron");
const real = BrowserWindow.prototype.loadFile;
globalThis.asked = 0;
BrowserWindow.prototype.loadFile = function (...args) {
  return ++asked === 1 ? new Promise(() => {}) : real.apply(this, args);
};`,
);
const app = await _electron.launch({
  args: ["-r", lose, ".", "--user-data-dir=" + tmp, "--use-mock-keychain"],
});
try {
  const p = await app.firstWindow();
  await p.waitForSelector("nav .active", { timeout: 15000 });
  // Once it is there, it is not asked for again, which would lose typed text.
  await p.evaluate(() => (window.same = true));
  await new Promise((next) => setTimeout(next, 7000));
  assert.ok(await p.evaluate(() => window.same));
  assert.equal(await app.evaluate(() => globalThis.asked), 2);
  console.log("Start tests passed");
} finally {
  await app.close();
}
