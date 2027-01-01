// Resume versions: making, comparing, linking, reviewing and swapping them.
import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-resumes-"));
const bin = path.join(tmp, "bin"),
  log = path.join(tmp, "requests.jsonl"),
  reply = path.join(tmp, "reply.md");
fs.mkdirSync(bin);
fs.writeFileSync(
  path.join(bin, "fake.cjs"),
  `const fs=require("fs");const a=process.argv.slice(2).join(" ");
const say=(v)=>console.log(JSON.stringify(v));
if(a==="auth status")say({loggedIn:true});
else if(a.startsWith("-p")){fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(fs.readFileSync(0,"utf8"))+"\\n");
say({type:"result",is_error:false,result:fs.readFileSync(${JSON.stringify(reply)},"utf8")})}`,
);
const windows = process.platform === "win32";
const fake = `"${process.execPath}" "${path.join(bin, "fake.cjs")}"`;
fs.writeFileSync(
  path.join(bin, "claude" + (windows ? ".cmd" : "")),
  windows ? `@${fake} %*\r\n` : `#!/bin/sh\nexec ${fake} "$@"\n`,
  { mode: 0o755 },
);
const requests = () =>
  fs.readFileSync(log, "utf8").trim().split("\n").map(JSON.parse);
const main = "Ray Test\n- Built the billing service\n- Ran on-call";
const job = (n, company) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  ...{ company, name: "Engineer", date: "2026-12-01", status: "Saved" },
  ...{ due: "", next: "", notes: "Needs Go", channel: "" },
});
// A workspace from before versions existed.
fs.writeFileSync(
  path.join(tmp, "workspace.json"),
  JSON.stringify({
    config: { provider: "Claude Code", model: "" },
    real: {
      jobs: [job(1, "Acme"), job(2, "Globex")],
      ...{ people: [], history: [], drafts: {}, profile: "" },
      ...{ resume: main, target: "Backend Engineer" },
    },
  }),
);
const errors = [];
const app = await _electron.launch({
  args: [".", "--user-data-dir=" + tmp, "--use-mock-keychain"],
  env: {
    ...process.env,
    ...{ USERPROFILE: tmp, HOME: tmp },
    PATH: bin + path.delimiter + process.env.PATH,
  },
});
const p = await app.firstWindow();
p.setDefaultTimeout(10000);
await p.setViewportSize({ width: 1340, height: 880 });
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
const click = (s) => p.locator(`[data-do="${s}"]`).first().click();
const real = () => p.evaluate(() => api.load().then((v) => v.current.real));
const box = (name) => p.locator(`#version [name=${name}]`);
const shot = async (name) => {
  if (process.env.RAY_SHOTS)
    await p.screenshot({
      path: path.join(process.env.RAY_SHOTS, name + ".png"),
    });
};
const ask = async (role, tool = 6) => {
  await click("nav:AI tools");
  await click("agent:" + tool);
  await p.locator("#run [name=role]").selectOption({ label: role });
  const sent = await p.locator(".sent").innerText();
  await p.locator("#run .primary").click();
  await p.getByText("Send reply").waitFor();
  return [sent, requests().at(-1)];
};
try {
  await p.waitForSelector("nav .active");
  fs.writeFileSync(reply, "Fine.");
  // Without versions nothing changes.
  const [before, first] = await ask("Engineer · Acme");
  assert.match(before, /Saved resume, \d+ words/);
  assert.match(first, /Built the billing service/);

  // A version made from a role is used for that role once it is saved.
  await click("nav:Applications");
  await p
    .locator('[data-do^="show:jobs:"]', { hasText: "Acme" })
    .first()
    .click({ position: { x: 20, y: 10 } });
  await click("version-for:" + job(1).id);
  assert.equal(await box("name").inputValue(), "Acme, Engineer");
  assert.equal(await box("text").inputValue(), main);
  await p.getByText("The same as your main resume so far.").waitFor();
  await box("name").fill("Platform <b>roles</b>");
  await box("text").fill(
    main.replace("the billing service", "the Go platform") + "\n- Go, Kafka",
  );
  await p.locator("#version-changes ins", { hasText: "Go, Kafka" }).waitFor();
  assert.deepEqual(
    await p.locator("#version-changes :is(del, ins)").allInnerTexts(),
    ["billing service", "Go platform", "- Go, Kafka"],
  );
  await shot("version-new");
  // Typing is kept when leaving the page, also when another one is started.
  await click("nav:Profile");
  await click("nav:Resumes");
  await p.getByText("Not saved yet").waitFor();
  assert.equal((await real()).resumes, undefined);
  await click("version-new");
  assert.equal(await box("text").inputValue(), main);
  await p.locator("output").getByText("Undo").click();
  assert.match(await box("text").inputValue(), /Kafka/);
  await p.locator("#version").getByText("Cancel").click();
  await click("version-new");
  await box("name").fill("Platform <b>roles</b>");
  await box("text").fill(
    main.replace("the billing service", "the Go platform"),
  );
  await p.locator("#version .primary").click();
  await p.getByText("Version saved").waitFor();
  await p.locator("#version-role").selectOption({ label: "Engineer · Acme" });
  await p.getByText("Acme uses this version").waitFor();
  let data = await real();
  const [made] = data.resumes;
  assert.equal(data.jobs[0].resume, made.id);
  assert.equal(data.resume, main);
  await shot("version");

  // Its role gets the version, and the other one the main resume.
  const [listed, own] = await ask("Engineer · Acme");
  assert.match(listed, /Resume version Platform <b>roles<\/b>/);
  assert.match(own, /the Go platform/);
  assert.doesNotMatch(own, /billing/);
  assert.match((await ask("Engineer · Globex"))[1], /billing/);

  // Changes go into the version that was reviewed.
  fs.writeFileSync(
    reply,
    "Overall 5/10.\n\n| Bullet | Score | What is missing | Rewrite | Reason |\n|---|---|---|---|---|\n| Ran on-call | 3 | Scope | Ran on-call for twelve services alone | Shows scope |",
  );
  await click("nav:AI tools");
  await click("agent:0");
  await p
    .locator("#run [name=role]")
    .selectOption({ label: "Engineer · Acme" });
  await p.waitForFunction(() =>
    document.querySelector("#run [name=input]").value.includes("Go platform"),
  );
  await p.locator("#run .primary").click();
  await p.locator('[data-do^="accept:"]').click();
  await p.getByText("roles</b> updated").waitFor();
  data = await real();
  assert.match(data.resumes[0].text, /twelve services/);
  assert.equal(data.resume, main);
  await p.locator("output").getByText("Undo").click();
  data = await real();
  assert.doesNotMatch(data.resumes[0].text, /twelve services/);

  // A backup holds them, and a broken one is refused.
  const check = (change) =>
    p.evaluate(
      async ([real, change]) => {
        const { validateBackup } = await import("./backup.js");
        if (change) real.resumes[0][change] = 1;
        try {
          validateBackup({ config: { provider: "", model: "" }, real });
          return true;
        } catch {
          return false;
        }
      },
      [data, change],
    );
  assert.equal(await check(""), true);
  assert.equal(await check("text"), false);

  // Swapping keeps the old main resume, and can be undone.
  await click("nav:Profile");
  await click("nav:Resumes");
  await shot("versions");
  await click("version:" + made.id);
  await click("version-main");
  data = await real();
  assert.match(data.resume, /Go platform/);
  assert.equal(data.resumes[0].text, main);
  assert.equal(data.jobs[0].resume, "");
  await p.locator("output").getByText("Undo").click();
  data = await real();
  assert.equal(data.resume, main);
  assert.equal(data.jobs[0].resume, made.id);

  // Deleting one sends its roles back to the main resume.
  await click("version:" + made.id);
  await click("version-delete");
  data = await real();
  assert.deepEqual(data.resumes, []);
  assert.equal(data.jobs[0].resume, "");
  assert.match((await ask("Engineer · Acme"))[1], /billing/);
  // The review of a deleted version can no longer change anything.
  await click("nav:History");
  await p
    .locator('[data-do^="session:"]', { hasText: "Resume checker" })
    .click();
  await p.getByText("can only be copied").waitFor();
  assert.deepEqual(errors, []);
  console.log("Resume version tests passed");
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
}
