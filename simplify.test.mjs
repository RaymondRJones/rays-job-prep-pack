// Simplify through a stand-in for Claude Code, and the resume PDF with marks.
// Nothing here reaches Simplify, an AI provider or an employer.
import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-simplify-"));
const bin = path.join(tmp, "bin");
const log = path.join(tmp, "calls.jsonl");
const world = path.join(tmp, "world.json");
fs.mkdirSync(bin);
const set = (v) =>
  fs.writeFileSync(
    world,
    JSON.stringify({ ...JSON.parse(fs.readFileSync(world, "utf8")), ...v }),
  );
fs.writeFileSync(world, '{"link":"missing","apply":{}}');
fs.writeFileSync(
  path.join(bin, "fake.cjs"),
  `const fs=require("fs");const args=process.argv.slice(2),a=args.join(" ");
const file=${JSON.stringify(world)},w=JSON.parse(fs.readFileSync(file,"utf8"));
const put=(v)=>fs.writeFileSync(file,JSON.stringify({...w,...v}));
const say=(v)=>console.log(typeof v==="string"?v:JSON.stringify(v));
const note=(v)=>fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(v)+"\\n");
if(a==="auth status")say({loggedIn:true});
else if(a==="mcp get simplify"){if(w.link==="missing"){console.error("No MCP server found");process.exit(1)}
say("simplify:\\n  Status: "+(w.link==="connected"?"✔ Connected":"! Needs authentication")+"\\n  URL: https://mcp.simplify.jobs/mcp")}
else if(a.startsWith("mcp add")){note({add:args});put({link:"signin"})}
else if(a.startsWith("mcp login")){note({login:args});put({link:"connected"})}
else if(fs.existsSync("simplify.json")){const input=fs.readFileSync(0,"utf8");
const config=JSON.parse(fs.readFileSync("simplify.json","utf8"));
note({tools:args[args.indexOf("--allowedTools")+1],args:a,input,url:config.mcpServers.simplify.url});
say({type:"system",subtype:"init",mcp_servers:[{name:"simplify",status:"connected"}]});
const use=(name,input,out)=>{say({type:"assistant",message:{content:[{type:"tool_use",id:name,name:"mcp__simplify__"+name,input}]}});
if(out!==undefined)say({type:"user",message:{content:[{type:"tool_result",tool_use_id:name,content:[{type:"text",text:out}]}]}})};
const end=(v)=>say({type:"result",subtype:"success",is_error:false,result:"Here it is:\\n\`\`\`json\\n"+JSON.stringify(v)+"\\n\`\`\`"});
if(input.includes("search_jobs")){const found=input.includes("job title")?w.aimed:w.matches;
use("search_jobs",{},JSON.stringify({items:found.map((x)=>({...x,auto_apply_enabled:x.autopilot}))}));end(found)}
else if(input.includes("Job Tracker"))end(w.tracker);
else if(input.includes("get_auto_apply_credits")){use("get_auto_apply_settings",{},"Tailor resume: on");end(w.ready)}
else if(/^I confirmed/.test(input)){const id=input.match(/job ID "([^"]+)"/)[1],r=w.apply[id];
if(r==="refused")return say({type:"result",is_error:true,result:"Daily limit reached"});
use("auto_apply_to_job",{req:{posting_id:id}},r==="crash"?undefined:JSON.stringify(r));
if(r==="crash")process.exit(1);
end(r)}
else if(input.includes("get_application_status")){use("get_application_status",{},JSON.stringify(w.status));end(w.status)}}
else if(a.startsWith("-p")){fs.readFileSync(0);say({type:"result",is_error:false,result:w.review})}`,
);
const windows = process.platform === "win32";
const fake = `"${process.execPath}" "${path.join(bin, "fake.cjs")}"`;
fs.writeFileSync(
  path.join(bin, "claude" + (windows ? ".cmd" : "")),
  windows ? `@${fake} %*\r\n` : `#!/bin/sh\nexec ${fake} "$@"\n`,
  { mode: 0o755 },
);
const calls = () =>
  fs.existsSync(log)
    ? fs.readFileSync(log, "utf8").trim().split("\n").map(JSON.parse)
    : [];

const errors = [];
let app, p;
const launch = async () => {
  app = await _electron.launch({
    args: [".", "--user-data-dir=" + tmp, "--use-mock-keychain"],
    env: {
      ...process.env,
      USERPROFILE: tmp,
      HOME: tmp,
      PATH: bin + path.delimiter + process.env.PATH,
    },
  });
  p = await app.firstWindow();
  p.setDefaultTimeout(15000);
  await p.setViewportSize({ width: 1340, height: 880 });
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (["error", "warning"].includes(m.type())) errors.push(m.text());
  });
  await p.waitForSelector("nav .active");
  // Links are recorded instead of opened.
  await app.evaluate(({ shell }) => {
    globalThis.opened = [];
    shell.openExternal = async (url) => opened.push(url);
  });
};
const click = (s) => p.locator(`[data-do="${s}"]`).first().click();
const jobs = () =>
  p.evaluate(() => api.load().then((v) => v.current.real.jobs));
const shot = (name) => p.screenshot({ path: path.join(tmp, name + ".png") });
const row = (text) => p.locator(".job", { hasText: text }).first();
const link = (n) => "https://jobs.example.com/" + n;
try {
  await launch();
  await click("config");
  await p.locator('[name=provider][value="Claude Code"]').check();
  await p.locator("dialog .primary").click();

  // Connecting adds the official server once, signs in, then brings in jobs.
  set({
    matches: [
      ["j1", "Platform Engineer", "Globex", true],
      ["j2", "Backend Engineer", "Initech", true],
      ["j3", "Site Reliability Engineer", "Umbrella", true],
      ["j4", "Data Engineer", "Hooli", false],
    ].map(([id, title, company, autopilot], n) => ({
      ...{ id, title, company, autopilot, location: "Remote", pay: "$150k" },
      ...{ url: link(n), posted: "Dec 30", why: "Fits your stack" },
    })),
  });
  await click("nav:Apply");
  await p.getByRole("heading", { name: "Connect Simplify" }).waitFor();
  assert.equal(calls().length, 0);
  await shot("connect");
  await click("hub-connect");
  await row("Globex").waitFor();
  assert.equal(
    calls()[0].add.join(" "),
    "mcp add --transport http simplify https://mcp.simplify.jobs/mcp --scope user",
  );
  const search = calls().at(-1);
  // Reading can never submit, and no other connector or tool is available.
  assert.equal(
    search.tools,
    ["search_jobs", "get_job", "get_my_matches", "get_preferences"]
      .map((name) => "mcp__simplify__" + name)
      .join(","),
  );
  assert.match(search.args, /--tools {2}--restricted .*--strict-mcp-config/);
  assert.equal(search.url, "https://mcp.simplify.jobs/mcp");
  assert.equal(await p.locator("[data-job]:checked").count(), 5);
  assert.equal((await jobs()).length, 0);
  await shot("matches");

  // Applying needs a yes to this list, this resume and these settings.
  set({
    ready: {
      missing: [],
      credits: 9,
      resumes: [
        { id: "r1", name: "Old" },
        { id: "r2", name: "Main", main: true },
      ],
    },
    apply: {
      j1: { submission: "s1", url: link("run1"), status: "SUBMITTED" },
      j2: { submission: "s2", url: link("run2"), status: "QUEUED" },
    },
  });
  for (const name of ["Umbrella", "Hooli"])
    await row(name).locator("input").uncheck();
  await click("hub-apply");
  await p.getByText("it can’t be undone").waitFor();
  assert.ok(!calls().some((c) => c.input?.includes("auto_apply_to_job ")));
  assert.equal(await p.locator("dialog [name=resume]").inputValue(), "r2");
  assert.match(
    await p.locator("dialog").innerText(),
    /up to 2 of your 9 credits/,
  );
  await shot("confirm");
  await p.locator("dialog .primary").click();
  await p.getByText("2 applications handed to Autopilot").waitFor();
  const sent = calls().filter((c) => /^I confirmed/.test(c.input ?? ""));
  assert.equal(sent.length, 2);
  assert.match(sent[0].input, /"j1".*"r2".*Tailor resume: on/);
  assert.equal(
    sent[0].tools,
    "mcp__simplify__auto_apply_to_job,mcp__simplify__get_application_status",
  );
  let all = await jobs();
  const at = (name) => all.find((x) => x.company === name);
  assert.equal(at("Globex").status, "Applied");
  // Queued is not applied, and is never offered a second time.
  assert.equal(at("Initech").status, "Saved");
  assert.equal(at("Initech").run, "s2");
  assert.equal(await p.locator('[aria-label*="at Initech"]').count(), 0);
  await shot("progress");
  await click("hub-run:" + at("Initech").id);
  assert.deepEqual(await app.evaluate(() => opened), [link("run2")]);
  set({ status: { submission: "s2", status: "SUBMITTED" } });
  await click("hub-status:" + at("Initech").id);
  await p.getByText("Applied to Initech").waitFor();
  all = await jobs();
  assert.equal(at("Initech").status, "Applied");

  // If it is unclear whether it went out, the app says so and will not retry.
  set({ apply: { j3: "crash" } });
  await row("Umbrella").getByText("Apply", { exact: true }).click();
  await p.locator("dialog .primary").click();
  await p.getByText("May have been submitted").waitFor();
  all = await jobs();
  assert.equal(at("Umbrella").run, "pending");
  // A limit before anything was sent leaves the role ready.
  await p.evaluate(() =>
    document.querySelector('[data-do="hub-clear"]')?.click(),
  );
  set({
    matches: [
      {
        ...{
          id: "j5",
          title: "Go Engineer",
          company: "Stark",
          autopilot: true,
        },
        url: link(5),
      },
    ],
    apply: { j5: "refused" },
  });
  await click("hub-matches");
  await row("Stark").getByText("Apply", { exact: true }).click();
  await p.locator("dialog .primary").click();
  await p.getByText("Daily limit reached").waitFor();
  all = await jobs();
  assert.equal(at("Stark").run, "");
  assert.equal(at("Stark").status, "Saved");
  await row("Stark").waitFor();
  // Without credits nothing can be submitted by Autopilot.
  set({ ready: { missing: [], credits: 0, resumes: [{ id: "r1" }] } });
  await row("Stark").getByText("Apply", { exact: true }).click();
  await p.getByText("0 Autopilot credits left").waitFor();
  assert.equal(await p.locator("dialog [name=resume]").count(), 0);
  await p.keyboard.press("Escape");

  // One button picks a job that fits, and offers another before it applies.
  set({
    ready: { missing: [], credits: 5, resumes: [{ id: "r1", name: "Main" }] },
    aimed: [
      ["a1", "Backend Engineer", "Soylent", true, true],
      ["a2", "Backend Engineer", "Tyrell", true, true],
      ["a3", "Principal Architect", "Weyland", false, true],
      ["a4", "Backend Engineer", "Cyberdyne", true, false],
    ].map(([id, title, company, fits, autopilot], n) => ({
      ...{ id, title, company, fits, autopilot, url: link("aim" + n) },
      why: "Go and Postgres, 4 years",
    })),
    apply: {
      a1: { submission: "s8", status: "SUBMITTED" },
      a2: { submission: "s8", status: "SUBMITTED" },
    },
  });
  await click("hub-aim:mine");
  await p.locator("[name=aimTitle]").fill("");
  await click("hub-lucky");
  await p.getByText("Add the job title").waitFor();
  await p.locator("[name=aimTitle]").fill("Backend Engineer");
  await p.locator("[name=aimYears]").fill("5");
  await p.locator("[name=aimStack]").fill("Go, Postgres");
  await shot("aim");
  const searches = () =>
    calls().filter((c) => /^Call search_jobs/.test(c.input ?? "")).length;
  const was = searches();
  await click("hub-lucky");
  const chosen = p.locator("dialog .chosen");
  await chosen.waitFor();
  assert.match(
    calls().findLast((c) => /^Call search_jobs/.test(c.input ?? "")).input,
    /"Backend Engineer", and ask for no more than 5 years.*"Go, Postgres"/,
  );
  await shot("picked");
  assert.doesNotMatch(await p.locator("body").innerText(), /\$\{|undefined/);
  // A near miss is not offered in the list either.
  assert.equal(await p.locator(".job", { hasText: "Weyland" }).count(), 0);
  const first = await chosen.innerText();
  assert.match(first, /Soylent|Tyrell/);
  await click("hub-another");
  const other = first.includes("Soylent") ? "Tyrell" : "Soylent";
  await chosen.getByText(other).waitFor();
  // Nothing was sent or saved for the one that was passed over.
  all = await jobs();
  assert.ok(!at("Soylent") && !at("Tyrell"));
  await p.locator("dialog .primary").click();
  await p.getByText("1 application submitted").waitFor();
  all = await jobs();
  assert.equal(at(other).status, "Applied");
  // Then the one that needs Chrome. A job that does not fit is never picked.
  await click("hub-lucky");
  await chosen.getByText("Cyberdyne").waitFor();
  assert.match(await p.locator("dialog").innerText(), /opens in Chrome/);
  await p.keyboard.press("Escape");
  // All of that used one search.
  assert.equal(searches(), was + 1);

  // The tracker adds what is new and leaves existing records alone.
  set({
    tracker: [
      ["Platform Engineer", "Globex", "Rejected", "2026-12-01"],
      ["QA Engineer", "Wayne", "Interview", "2026-12-02"],
      ["Designer", "Acme", "Applied", ""],
      ["Chef", "Diner", "Ghosted", ""],
    ].map(([title, company, status, date]) => ({
      ...{ title, company, status, date },
    })),
  });
  await click("hub-tracker");
  await p.getByText("Simplify has 4 jobs").waitFor();
  await shot("import");
  await p.locator("dialog .primary").click();
  await p.getByText("2 applications imported").waitFor();
  all = await jobs();
  assert.equal(at("Globex").status, "Applied");
  assert.equal(at("Wayne").status, "Interview");
  assert.equal(at("Wayne").date, "2026-12-02");
  assert.ok(!at("Diner"));

  // The resume is shown as the real PDF, also after a restart.
  await click("nav:Profile");
  const pdf = await app.evaluate(async ({ BrowserWindow }) => {
    const win = new BrowserWindow({ show: false });
    const item = (text) =>
      `<div style="display:flex;gap:12px;margin:5px 0"><span>•</span><span>${text}</span></div>`;
    await win.loadURL(
      "data:text/html;charset=utf-8," +
        encodeURIComponent(
          `<body style="font:14px/1.45 Georgia;margin:30px 50px"><h1 style="margin:0">Jane Doe</h1><p>jane@example.com · <a href="https://linkedin.com/in/jane">LinkedIn</a></p><h3 style="border-bottom:1px solid">EXPERIENCE</h3><div style="display:flex;justify-content:space-between"><b>Senior Engineer, Northwind</b><span>2021 to present</span></div>${item("Worked on the billing service and helped other teams with the questions they had about invoices and payments")}${item("Led migration of 14 services to Kubernetes, cutting deploy time from 40 to 6 minutes")}${item("Responsible for on-call")}<h3 style="border-bottom:1px solid">EDUCATION</h3><p>BS Computer Science</p></body>`,
        ),
    );
    const bytes = Array.from(await win.webContents.printToPDF({}));
    win.destroy();
    return bytes;
  });
  await p.locator("#file").setInputFiles({
    name: "jane.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(pdf),
  });
  await p.locator(".leaf canvas").waitFor();
  await p.locator("#profile .primary").click();
  await p.getByText("Profile saved").waitFor();
  await p.locator(".leaf canvas").waitFor();
  await shot("profile");
  assert.ok(!fs.readFileSync(path.join(tmp, "resume.rjp")).includes("%PDF"));
  await app.close();
  await launch();
  await click("nav:Profile");
  await p.locator(".leaf canvas").waitFor();

  // A review marks the bullets on that page, with the same numbers as the list.
  set({
    review:
      "**Overall: 6/10.** One excellent bullet.\n\n| Bullet | Score | What is missing | Rewrite | Reason |\n|---|---|---|---|---|\n| Worked on the billing service and helped other teams with the questions they had about invoices and payments | 5 | Result | Rebuilt the billing service and answered invoice questions for every other team | Starts with what you built |\n| Led migration of 14 services to Kubernetes, cutting deploy time from 40 to 6 minutes | 9 | Nothing | Leave unchanged | Clear result |\n| Responsible for on-call | 2 | Scope | Ran on-call for [how many?] services | Shows ownership |",
  });
  await click("nav:AI tools");
  await click("agent:0");
  await p.locator("#run .primary").click();
  await p.locator(".leaf .region").first().waitFor();
  assert.deepEqual(await p.locator(".leaf .region i").allInnerTexts(), [
    "1",
    "2",
    "9",
  ]);
  await shot("marked");
  const weakest = p.locator(".leaf .region.low");
  await weakest.click();
  assert.match(
    await p.locator(".suggestion.on").innerText(),
    /^1[^]*Shows ownership/,
  );
  // Marks are placed by the page's size, so the box must fit the page.
  const fits = await p.evaluate(() => {
    const [a, b] = [".leaf", ".leaf canvas"].map((s) =>
      document.querySelector(s).getBoundingClientRect(),
    );
    return Math.abs(a.height - b.height) < 1 && Math.abs(a.width - b.width) < 1;
  });
  assert.ok(fits);
  // There is ink under each mark, and none right below the last bullet.
  const ink = await p.evaluate(() => {
    const canvas = document.querySelector(".leaf canvas"),
      page = canvas.getBoundingClientRect(),
      k = canvas.width / page.width,
      dark = (x, y, w, h) =>
        canvas
          .getContext("2d")
          .getImageData((x - page.x) * k, (y - page.y) * k, w * k, h * k)
          .data.filter((v, i) => i % 4 === 0 && v < 120).length;
    return [...document.querySelectorAll(".leaf .region")].map((el) => {
      const r = el.getBoundingClientRect();
      return [
        dark(r.x, r.y, r.width, r.height),
        dark(r.x, r.bottom, r.width, 2),
      ];
    });
  });
  for (const [inside, below] of ink) assert.ok(inside > 50 && below < 5, ink);
  // The mark covers both lines of a wrapped bullet, and sits on its own text.
  const [one, two] = await Promise.all(
    [".low", ".mid"].map((c) => p.locator(".leaf .region" + c).boundingBox()),
  );
  assert.ok(two.height > one.height * 1.6, `${two.height} ${one.height}`);
  assert.ok(two.y + two.height < one.y);
  await click("markup:changes");
  await p.locator(".leaf .region span").first().waitFor();
  assert.match(
    await p.locator(".leaf").innerText(),
    /Rebuilt the billing service/,
  );
  assert.ok((await p.locator(".leaf mark").count()) === 1);
  // The old words are covered completely.
  const covered = await p
    .locator(".leaf .region:has(span)")
    .evaluateAll((list) =>
      list.every((el) => {
        const [a, b] = [el, el.querySelector("span")].map((x) =>
          x.getBoundingClientRect(),
        );
        return b.width >= a.width - 1 && b.height >= a.height - 1;
      }),
    );
  assert.ok(covered);
  await shot("changes");
  await click("acceptAll");
  await p.locator(".leaf .region.done").waitFor();
  await p.setViewportSize({ width: 420, height: 800 });
  await shot("narrow-review");
  await click("nav:Apply");
  await row("Stark").waitFor();
  await shot("narrow-apply");
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    0,
  );
  await p.setViewportSize({ width: 1340, height: 880 });
  // Removing the resume removes the stored file too.
  await click("nav:Profile");
  await click("editText:resume");
  await p.locator("[name=resume]").fill("");
  await p.locator("#profile .primary").click();
  await p.getByText("Profile saved").waitFor();
  assert.ok(!fs.existsSync(path.join(tmp, "resume.rjp")));
  // Backups accept the new fields.
  await p.evaluate(async () => {
    const { validateBackup } = await import("./backup.js");
    const { current } = await api.load();
    validateBackup({ config: current.config, real: current.real });
  });
  assert.deepEqual(errors, []);
  console.log("Simplify tests passed", tmp);
} catch (e) {
  console.log(tmp, errors);
  await p?.screenshot({ path: path.join(tmp, "failed.png") }).catch(() => {});
  throw e;
} finally {
  await app.close().catch(() => {});
}
