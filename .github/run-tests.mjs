// Runs the steps of "npm test" for CI, with the test files side by side.
// Each one opens its own app with its own data, and mostly waits.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createInterface } from "node:readline";

const { scripts } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const [build, ...tests] = scripts.test.split("&&").map((s) => s.trim());
if (!build.includes("build.mjs") || !tests.length)
  throw Error("Expected npm test to build first, then run test files.");

const run = (command) =>
  new Promise((resolve) => {
    const start = Date.now();
    const say = (text) => console.log(`[${command}] ${text}`);
    const child = spawn(command, { shell: true });
    for (const stream of [child.stdout, child.stderr])
      createInterface({ input: stream }).on("line", say);
    child.on("close", (code) => {
      const seconds = ((Date.now() - start) / 1000).toFixed(1);
      say(`${code === 0 ? "passed" : "FAILED"} in ${seconds}s`);
      resolve(code === 0);
    });
  });
// Let every command finish, so one run shows every failure.
const all = async (commands) => {
  const passed = await Promise.all(commands.map(run));
  if (passed.includes(false)) process.exit(1);
};

// Electron downloads itself on first use. Do it once, before tests share it.
await all([build, "npx --no-install install-electron"]);
await all(tests);
