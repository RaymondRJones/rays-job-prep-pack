// My details: by hand, from the resume, and by telling a stand-in AI agent.
import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-details-"));
const bin = path.join(tmp, "bin"),
  log = path.join(tmp, "requests.jsonl"),
  reply = path.join(tmp, "reply.json");
fs.mkdirSync(bin);
fs.writeFileSync(
  path.join(bin, "fake.cjs"),
  `const fs=require("fs");const a=process.argv.slice(2).join(" ");
if(a==="auth status")console.log(JSON.stringify({loggedIn:true}));
else if(a.startsWith("-p")){fs.appendFileSync(${JSON.stringify(log)},fs.readFileSync(0,"utf8").trim()+"\\n");
console.log(JSON.stringify({type:"result",is_error:false,result:fs.readFileSync(${JSON.stringify(reply)},"utf8")}))}`,
);
const windows = process.platform === "win32";
const fake = `"${process.execPath}" "${path.join(bin, "fake.cjs")}"`;
fs.writeFileSync(
  path.join(bin, "claude" + (windows ? ".cmd" : "")),
  windows ? `@${fake} %*\r\n` : `#!/bin/sh\nexec ${fake} "$@"\n`,
  { mode: 0o755 },
);
const answers = [
  { question: "First name", answer: "Samuel", company: "" },
  { question: "Gender", answer: "Private one", company: "" },
  { question: "Password", answer: "hunter2", company: "" },
  { question: "Why us?", answer: "I like maps.", company: "Globex" },
];
fs.writeFileSync(
  path.join(tmp, "workspace.json"),
  JSON.stringify({
    config: { provider: "Claude Code", model: "claude-opus-5-5" },
    real: {
      ...{ jobs: [], people: [], history: [], target: "", profile: "" },
      resume:
        "SAM O'RIVERA\nsam@example.com | (555) 010-2000 | linkedin.com/in/samr\n\nEXPERIENCE\nEngineer, Acme, 2019 - 2024",
      standing: { legalName: "Samuel Rivera", authorized: "Yes" },
      answers,
    },
  }),
);
const app = await _electron.launch({
  args: [".", "--user-data-dir=" + tmp, "--use-mock-keychain"],
  env: {
    ...process.env,
    HOME: tmp,
    USERPROFILE: tmp,
    PATH: bin + path.delimiter + process.env.PATH,
  },
});
try {
  const p = await app.firstWindow();
  p.setDefaultTimeout(15000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.waitForSelector("nav .active");
  const real = async () => (await p.evaluate(() => api.load())).current.real;
  const until = async (check) => {
    for (const end = Date.now() + 10000; Date.now() < end;) {
      if (await check(await real())) return;
      await new Promise((next) => setTimeout(next, 50));
    }
    throw Error("Timed out: " + check);
  };
  const press = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const box = (name) => p.locator(`dialog [name=${name}]`);
  const status = () => p.locator("#details-status").innerText();
  const open = async () => {
    await p.locator('[data-do="nav:Profile"]').first().click();
    await press("My details");
  };

  // From the resume: only empty fields, and nothing is saved before Save.
  await open();
  await press("Fill in from my resume");
  assert.equal(await box("preferredName").inputValue(), "Sam O'Rivera");
  assert.equal(await box("legalName").inputValue(), "Samuel Rivera");
  assert.equal(await box("email").inputValue(), "sam@example.com");
  assert.equal(await box("phone").inputValue(), "(555) 010-2000");
  assert.equal(
    await box("linkedin").inputValue(),
    "https://www.linkedin.com/in/samr/",
  );
  assert.match(await status(), /^Filled in: Name to use on applications, /);
  assert.ok(!(await real()).standing.email);
  await box("phone").fill("555-010-3000");
  await press("Save");
  await until((x) => x.standing.phone === "555-010-3000");
  assert.equal((await real()).linkedin, "https://www.linkedin.com/in/samr/");
  assert.ok(!("linkedin" in (await real()).standing));

  // With AI: shows each change, and saves only the ones left ticked.
  fs.writeFileSync(
    reply,
    "Sure: " +
      JSON.stringify({
        changes: [
          { key: "preferredName", value: "Sam Rivera" },
          { key: "email", value: "new@example.com" },
          { key: "phone", value: "555-010-3000" },
          { key: "sponsor", value: "Perhaps" },
          { key: "autoSubmit", value: "true" },
          { key: "linkedin", value: "https://evil.example/in/sam" },
        ],
        answers: [
          { id: 0, answer: "Sam <b>" },
          { id: 9, question: "Nobody", answer: "x" },
          { id: null, question: "Site password", answer: "x" },
          { id: null, question: "Middle name", answer: "None" },
        ],
        note: "Your resume still says O'Rivera.",
      }),
  );
  await open();
  await press("Ask AI");
  assert.match(await status(), /Write what should change/);
  await box("request").fill("My name is Sam Rivera");
  await box("website").fill("sam.example");
  await press("Ask AI");
  await p.getByText("Save these changes?").waitFor();
  const shown = await p.locator("dialog .check").allInnerTexts();
  assert.equal(shown.length, 4, shown.join("\n"));
  assert.match(shown[0], /Sam O'Rivera → Sam Rivera/);
  assert.match(shown[2], /First name\s+Samuel → Sam <b>/);
  assert.match(await p.locator("dialog .notice").innerText(), /still says/);
  assert.equal((await real()).standing.preferredName, "Sam O'Rivera");
  // Back keeps what was typed.
  await press("Back");
  assert.equal(await box("website").inputValue(), "sam.example");
  assert.equal(await box("request").inputValue(), "My name is Sam Rivera");
  await press("Ask AI");
  await p.getByText("Save these changes?").waitFor();
  await box("c1").uncheck();
  await press("Save changes");
  await until((x) => x.standing.preferredName === "Sam Rivera");
  let now = await real();
  assert.equal(now.standing.email, "sam@example.com");
  assert.equal(now.standing.website, "sam.example");
  assert.deepEqual(
    now.answers.map((a) => a.answer),
    ["Sam <b>", "Private one", "hunter2", "I like maps.", "None"],
  );
  assert.ok(!now.autoSubmit);
  // Personal answers and passwords are not in what the agent gets.
  const sent = fs.readFileSync(log, "utf8");
  assert.match(sent, /I like maps/);
  assert.doesNotMatch(sent, /Private one|hunter2/);
  await press("Undo");
  await until((x) => x.standing.preferredName === "Sam O'Rivera");
  assert.deepEqual((await real()).answers, answers);

  // An answer that changes nothing says why. An unreadable one says so.
  for (const [text, expected] of [
    ['{"changes":[],"note":"Which email?"}', /Which email\?/],
    ["I cannot", /could not be read/],
  ]) {
    fs.writeFileSync(reply, text);
    await open();
    await box("request").fill("Change my email");
    await press("Ask AI");
    await p.locator("#details-status").filter({ hasText: expected }).waitFor();
    await press("Cancel");
  }

  // What a resume says about someone, and what only looks like it.
  const read = (...args) =>
    p.evaluate(
      async (x) => (await import("./resume.js")).contactFrom(...x),
      args,
    );
  assert.equal((await read("Senior Software Engineer\nx")).preferredName, "");
  assert.equal((await read("Contact\nTop Skills")).preferredName, "");
  assert.equal(
    (await read("Ana María López | Madrid")).preferredName,
    "Ana María López",
  );
  assert.equal((await read("2019-2024 and 123456789012")).phone, "");
  assert.equal(
    (await read("me\ngithub.com/sam-r/maps")).website,
    "github.com/sam-r",
  );
  assert.deepEqual(errors, []);
  console.log("Details tests passed");
} finally {
  await app.close();
}
