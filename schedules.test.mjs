// Scheduled work: when it starts, what it sends, and that it never repeats.
import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-schedules-"));
const bin = path.join(tmp, "bin"),
  log = path.join(tmp, "requests.jsonl"),
  reply = path.join(tmp, "reply.md");
fs.mkdirSync(bin);
fs.writeFileSync(
  path.join(bin, "fake.cjs"),
  `const fs=require("fs");const a=process.argv.slice(2).join(" ");
const say=(v)=>console.log(JSON.stringify(v));
if(a==="auth status")say({loggedIn:true});
else if(a.startsWith("-p")){fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({args:a,input:fs.readFileSync(0,"utf8")})+"\\n");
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
  fs.existsSync(log)
    ? fs.readFileSync(log, "utf8").split("\n").slice(0, -1).map(JSON.parse)
    : [];
const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const ago = (days) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
};
const record = (n, company, more) => ({
  ...{ id: id(n), company, name: "Engineer " + n, date: ago(20) },
  ...{ status: "Applied", due: "", next: "", notes: "PRIVATE NOTE " + n },
  ...{ channel: "", ...more },
});
const person = (n, company, more) =>
  record(n, company, { name: "Person " + n, status: "Sent", ...more });
const day = 86400000,
  every = [0, 1, 2, 3, 4, 5, 6];
const schedule = (n, kind, more) => ({
  ...{ id: id(n), kind, days: every, time: "00:00", text: "" },
  ...{ paused: false, last: Date.now() - day, note: "", ...more },
});
fs.writeFileSync(
  path.join(tmp, "workspace.json"),
  JSON.stringify({
    config: { provider: "Claude Code", model: "" },
    prefs: {
      schedules: [
        // Missed earlier today, so it runs once on opening.
        schedule(91, "roles", { text: "Remote only" }),
        // Last due yesterday while closed, so it is skipped.
        schedule(92, "roles", {
          days: [new Date(Date.now() - day).getDay()],
          last: Date.now() - 3 * day,
        }),
        schedule(93, "followups", { paused: true }),
      ],
    },
    real: {
      jobs: [
        record(1, "Acme"),
        record(2, "Recent", { date: ago(3) }),
        record(3, "Booked", { due: ago(-2), next: "Follow up" }),
        record(4, "Due", { date: ago(8), due: ago(1), next: "Follow up" }),
        record(5, "Covered"),
        record(6, "Gone", { status: "Rejected" }),
        record(7, "Extra"),
      ],
      people: [person(11, "Covered", { job: id(5) })],
      ...{ history: [], drafts: {}, profile: "PRIVATE LINKEDIN" },
      ...{ resume: "PRIVATE RESUME", target: "Backend Engineer" },
    },
  }),
);
fs.writeFileSync(reply, "Done.");
const errors = [];
let app, p;
const launch = async () => {
  app = await _electron.launch({
    args: [".", "--user-data-dir=" + tmp, "--use-mock-keychain"],
    env: {
      ...process.env,
      ...{ USERPROFILE: tmp, HOME: tmp },
      PATH: bin + path.delimiter + process.env.PATH,
    },
  });
  p = await app.firstWindow();
  p.setDefaultTimeout(15000);
  await p.setViewportSize({ width: 1340, height: 880 });
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await p.waitForSelector("nav .active");
};
const click = (s) => p.locator(`[data-do="${s}"]`).first().click();
const state = () => p.evaluate(() => api.load().then((v) => v.current));
const until = async (check, what) => {
  for (let i = 0; i < 150; i++) {
    if (await check()) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw Error("Timed out waiting for " + what);
};
const shot = async (name) => {
  if (process.env.RAY_SHOTS)
    await p.screenshot({
      path: path.join(process.env.RAY_SHOTS, name + ".png"),
    });
};
try {
  await launch();
  await until(() => requests().length === 1, "the missed search");
  await p.locator("output").getByText("1 session is ready").waitFor();
  const [search] = requests();
  assert.match(search.args, /--tools WebSearch/);
  assert.match(search.input, /Backend Engineer[^]*Remote only/);
  assert.doesNotMatch(search.input, /PRIVATE/);
  await click("nav:AI tools");
  await click("nav:Scheduled work");
  await p.getByText(/^Skipped .*because RayJobPrep was closed/).waitFor();
  await p.getByText("Paused").waitFor();
  await shot("schedules");
  let { real, prefs } = await state();
  assert.equal(real.history.length, 1);
  assert.equal(real.history[0].schedule, id(91));
  assert.equal(real.history[0].error, "");

  // Opening the app again the same day does not repeat it.
  await app.close();
  await launch();
  await p.waitForTimeout(4500);
  assert.equal(requests().length, 1);

  // Follow-ups: through the contact where there is one, three at a time, and
  // not for what is recent, planned or closed.
  await click("nav:AI tools");
  await click("nav:Scheduled work");
  await click("schedule-run:" + id(93));
  await until(() => requests().length === 4, "three drafts");
  const drafts = requests().slice(1);
  assert.match(
    drafts[0].input,
    /Person 11 at Covered[^]*follow-up, not a first/,
  );
  assert.match(drafts[1].input, /PRIVATE RESUME[^]*Engineer 1 at Acme/);
  assert.match(drafts[2].input, /Engineer 4 at Due/);
  for (const { args } of drafts) assert.doesNotMatch(args, /WebSearch/);
  await p.locator("output").getByText("3 sessions are ready").waitFor();
  ({ real } = await state());
  assert.equal(real.history.find((s) => s.person)?.person, id(11));
  // The next run takes what is left, and the one after that has nothing to do.
  await click("schedule-run:" + id(93));
  await until(() => requests().length === 5, "the last draft");
  assert.match(requests()[4].input, /Engineer 7 at Extra/);
  await p.locator("output").getByText("1 session is ready").waitFor();
  await click("schedule-run:" + id(93));
  await p.getByText("Nobody to follow up with right now.").waitFor();
  assert.equal(requests().length, 5);
  // Nothing was marked as sent or changed.
  ({ real } = await state());
  assert.ok(real.jobs.every((x) => !x.log && !x.draft));
  assert.equal(real.people[0].status, "Sent");

  // Adding one starts with the next time, and needs at least one day.
  await click("schedule-add:roles");
  await shot("schedule-new");
  for (const n of [1, 2, 3, 4, 5]) await p.locator(`[name=day${n}]`).uncheck();
  await p.locator("[name=time]").fill("00:00");
  await p.locator("dialog .primary").click();
  await p.getByText("Choose at least one day.").waitFor();
  await p.locator("[name=day0]").check();
  await p.locator("dialog .primary").click();
  await p.getByText("Sun at 12:00 AM").waitFor();
  ({ prefs } = await state());
  assert.equal(prefs.schedules.length, 4);
  await click("schedule-delete:" + id(91));
  await p.locator("output").getByText("Undo").click();
  assert.equal((await state()).prefs.schedules.length, 4);

  // When a schedule is due, also over the end of a month.
  const slots = await p.evaluate(async () => {
    const { slot } = await import("./schedules.js");
    const at = (...v) => new Date(...v).getTime(),
      x = { days: [1, 5], time: "08:30" };
    return [
      // Friday, January 1, 2027.
      slot(x, at(2027, 0, 1, 8, 30), -1) === at(2027, 0, 1, 8, 30),
      slot(x, at(2027, 0, 1, 8, 29), -1) === at(2026, 11, 28, 8, 30),
      slot(x, at(2027, 0, 1, 8, 30), 1) === at(2027, 0, 4, 8, 30),
      slot({ ...x, days: [5] }, at(2027, 0, 1, 9), 1) === at(2027, 0, 8, 8, 30),
    ];
  });
  assert.deepEqual(slots, [true, true, true, true]);
  await p.setViewportSize({ width: 400, height: 800 });
  await shot("schedules-narrow");
  assert.deepEqual(errors, []);
  console.log("Scheduled work tests passed");
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
}
