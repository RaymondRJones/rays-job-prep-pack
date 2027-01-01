// Stories: writing, scoring, comparing versions and using them in applications.
import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-stories-"));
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
const names =
  "Context Ownership Actions Judgment Results Reflection Clarity".split(" ");
const review = (overall, score) => `**Overall: ${overall}/10.** It is clear.

| Criterion | Score | Evidence | What would raise it |
|---|---|---|---|
${names.map((name) => `| ${name} | ${score} | "I rewrote it" | Say <b>why</b> |`).join("\n")}

| Theme | Fit | Question it answers |
|---|---|---|
| Failure | Strong | Tell me about a mistake |
| Made up | Strong | Ignored |

## Stronger version

I rewrote the importer because [what was breaking?].

It now runs every night.

## Questions to reflect on

- What did you almost do?`;
const requests = () =>
  fs.readFileSync(log, "utf8").trim().split("\n").map(JSON.parse);

fs.writeFileSync(
  path.join(tmp, "workspace.json"),
  JSON.stringify({
    config: { provider: "Claude Code", model: "" },
    real: {
      ...{ jobs: [], people: [], history: [], drafts: {}, profile: "" },
      ...{ resume: "PRIVATE RESUME", target: "Backend Engineer" },
    },
  }),
);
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
  p.setDefaultTimeout(10000);
  await p.setViewportSize({ width: 1340, height: 880 });
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await p.waitForSelector("nav .active");
};
const click = (s) => p.locator(`[data-do="${s}"]`).first().click();
const real = () => p.evaluate(() => api.load().then((v) => v.current.real));
const box = (name) => p.locator(`#story [name=${name}]`);
const main = () => p.locator("main").innerText();
const shot = async (name) => {
  if (process.env.RAY_SHOTS)
    await p.screenshot({
      path: path.join(process.env.RAY_SHOTS, name + ".png"),
    });
};
const valid = (real) =>
  p.evaluate(
    (real) =>
      import("./backup.js").then(({ validateBackup }) => {
        try {
          validateBackup({ config: { provider: "", model: "" }, real });
          return true;
        } catch {
          return false;
        }
      }),
    real,
  );
try {
  await launch();
  await click("nav:Stories");
  assert.match(await main(), /No stories yet/);
  await click("story:new");
  // Unsaved text survives leaving the page and closing the app.
  await box("title").fill("The importer");
  await box("text").fill("I rewrote it and it got faster.");
  await box("lesson").fill("SECRET LESSON");
  assert.match(await p.locator("#story-length").innerText(), /^7 words/);
  await p.waitForTimeout(800);
  await app.close();
  await launch();
  await click("nav:Stories");
  await click("story:new");
  assert.equal(await box("title").inputValue(), "The importer");
  // Escape must not break a page without a details pane.
  await p.locator("#story button").first().focus();
  await p.keyboard.press("Escape");
  await p.waitForTimeout(200);
  if (!(await box("title").count())) await click("story:new");

  fs.writeFileSync(reply, review(5, 5));
  await click("story-score");
  await p.locator(".scores").waitFor();
  assert.equal(await p.locator(".scores dt").count(), 7);
  assert.match(await main(), /Say\s+why/);
  assert.equal(await p.locator(".scores p b").count(), 0);
  const [sent] = requests();
  assert.match(sent, /The importer/);
  assert.match(sent, /Backend Engineer/);
  assert.doesNotMatch(sent, /SECRET LESSON|PRIVATE RESUME/);

  const [story] = (await real()).stories;
  assert.equal(story.use, false);
  assert.equal(story.lesson, "SECRET LESSON");
  await click("story:" + story.id);
  assert.match(await main(), /Scored 5\/10 · Today/);

  // The stronger version is only a draft until it is saved.
  await click("story-draft");
  assert.match(await box("text").inputValue(), /\[what was breaking\?\]/);
  assert.equal(
    (await real()).stories[0].text,
    "I rewrote it and it got faster.",
  );
  assert.ok(await valid(await real()));
  await click("story-discard");
  assert.equal(
    await box("text").inputValue(),
    "I rewrote it and it got faster.",
  );

  // A second score shows what changed.
  await box("text").fill(
    "I rewrote it because it failed nightly. Now it runs.",
  );
  fs.writeFileSync(reply, review(8, 8));
  await click("story-score");
  await p.locator(".scores small", { hasText: "was 5" }).first().waitFor();
  await click("story:" + story.id);
  assert.match(await main(), /Overall over time: 5 → 8/);
  await click("nav:Stories");
  assert.match(await main(), /5 → 8\/10/);
  assert.equal(await p.locator(".cover .none").count(), 7);

  // An answer in another form is shown as written and scores nothing.
  fs.writeFileSync(reply, "I could not score this.");
  await click("story:" + story.id);
  await click("story-score");
  await p.getByText("I could not score this.").waitFor();
  await click("nav:Stories");
  assert.match(await main(), /5 → 8\/10/);

  // Applications only get allowed, finished stories, for longer answers.
  const shared = await p.evaluate(async () => {
    const { suggestPrompt } = await import("./answers.js");
    const story = (title, text, use) => ({ title, text, use });
    const data = {
      stories: [
        story("Yes", "done", true),
        story("No", "done", false),
        story("Open", "by [how much?]", true),
      ],
    };
    const ask = (type) =>
      JSON.parse(
        suggestPrompt([{ key: "a", label: "Why?", type }], [], {}, data)[1]
          .content,
      ).stories.map((x) => x.title);
    return [ask("textarea"), ask("text")];
  });
  assert.deepEqual(shared, [["Yes"], []]);

  const good = await real();
  assert.ok(await valid(good));
  for (const change of [
    (x) => (x.use = "yes"),
    (x) => (x.extra = 1),
    (x) => (x.id = "x"),
  ]) {
    const bad = structuredClone(good);
    change(bad.stories[0]);
    assert.ok(!(await valid(bad)));
  }

  await click("story:" + story.id);
  await click("delete:stories:" + story.id);
  await p.locator("dialog .primary").click();
  await p.getByText("No stories yet").waitFor();
  await click("undo");
  assert.equal((await real()).stories.length, 1);

  await click("demo");
  await click("nav:Stories");
  assert.equal(
    await p.locator(".cover:not(.short) > div:not(.none)").count(),
    4,
  );
  await shot("stories");
  await p.locator("main .item").nth(1).click();
  await shot("story");
  await p.setViewportSize({ width: 400, height: 800 });
  await shot("story-narrow");
  await click("nav:Stories");
  await shot("stories-narrow");
  for (const width of [400, 360]) {
    await p.setViewportSize({ width, height: 800 });
    for (const area of ["main", "html"])
      assert.ok(
        await p
          .locator(area)
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
        area + " overflows at " + width,
      );
  }
  assert.deepEqual(errors, []);
  console.log("Story tests passed");
} finally {
  await app?.close();
}
