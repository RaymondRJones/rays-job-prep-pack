// Runs the steps of "npm test" for CI, a few test files at a time.
// Each one opens its own app with its own data. Starting them all at once takes
// longer, and a busy computer makes them time out.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import { createInterface } from "node:readline";

const { scripts } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const [build, ...tests] = scripts.test.split("&&").map((s) => s.trim());
if (!build.includes("build.mjs") || !tests.length)
  throw Error("Expected npm test to build first, then run test files.");

const together = 3,
  limit = 5 * 60 * 1000;
// Ends a test with the app and the browsers it opened. Elsewhere Playwright
// closes them when its test is told to stop.
const end = (child) =>
  process.platform === "win32"
    ? execFile("taskkill", ["/pid", child.pid, "/t", "/f"], () => {})
    : child.kill();

const run = (command) =>
  new Promise((resolve) => {
    const start = Date.now();
    const say = (text) => console.log(`[${command}] ${text}`);
    const child = spawn(command, { shell: true });
    for (const stream of [child.stdout, child.stderr])
      createInterface({ input: stream }).on("line", say);
    const timer = setTimeout(() => {
      say("stopped, because it took more than 5 minutes");
      end(child);
    }, limit);
    child.on("close", (code) => {
      clearTimeout(timer);
      const seconds = ((Date.now() - start) / 1000).toFixed(1);
      say(`${code === 0 ? "passed" : "FAILED"} in ${seconds}s`);
      resolve(code === 0);
    });
  });
// Let every command finish, so one run shows every failure.
const all = async (commands) => {
  const waiting = [...commands],
    passed = [];
  const next = async () => {
    while (waiting.length) passed.push(await run(waiting.shift()));
  };
  await Promise.all(Array.from({ length: together }, next));
  if (passed.includes(false)) process.exit(1);
};

// Electron downloads itself on first use. Do it once, before tests share it.
await all([build, "npx --no-install install-electron"]);
await all(tests);
