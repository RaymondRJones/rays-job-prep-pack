// The packaged app blocks Node debugging, so open it the way Chrome tools do.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const child = spawn(
  process.argv[2],
  [
    "--user-data-dir=" + fs.mkdtempSync(path.join(os.tmpdir(), "rayjobprep-")),
    "--remote-debugging-port=9377",
    "--use-mock-keychain",
  ],
  {
    stdio: "inherit",
    // Nothing listens here. Making a code still loads the phone files.
    env: { ...process.env, RAY_PHONE_RELAY: "http://127.0.0.1:9" },
  },
);
let browser;
try {
  for (let i = 0; i < 60 && !browser; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    browser = await chromium
      .connectOverCDP("http://127.0.0.1:9377")
      .catch(() => null);
  }
  assert.ok(browser, "The packaged app did not start.");
  const page = browser.contexts()[0].pages()[0];
  await page.waitForSelector("nav .active");
  assert.equal(await page.title(), "RayJobPrep");
  const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
  assert.equal(await page.locator(".version").innerText(), "v" + version);
  assert.ok(
    await page.locator(".brand img").evaluate((img) => img.naturalWidth > 0),
  );
  const phone = await page.evaluate(() => api.phonePair());
  assert.ok(phone.pairing?.link.startsWith("http://127.0.0.1:9/#"));
  await page.screenshot({ path: "dist/smoke.png" });
  console.log("Packaged app opens");
} finally {
  await browser?.close();
  child.kill();
}
