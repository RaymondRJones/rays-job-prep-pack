import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { zipSync, strToU8 } from "fflate";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-prep-"));
// Fake CLIs that record what the app sends and answer in each tool's real format.
const log = path.join(tmp, "requests.jsonl");
const bin = path.join(tmp, "bin");
const cache = path.join(tmp, ".gemini", "tmp");
fs.mkdirSync(path.join(cache, "existing-project"), { recursive: true });
fs.mkdirSync(bin);
fs.writeFileSync(
  path.join(bin, "fake.cjs"),
  `const fs=require("fs");const [name,...args]=process.argv.slice(2);const a=args.join(" ");
const say=(v)=>console.log(typeof v==="string"?v:JSON.stringify(v));
if(a==="auth status")say({loggedIn:true});
else if(a==="login status")say("Logged in");
else if(a==="debug models")say({models:[{slug:"gpt-test",visibility:"list"},{slug:"secret",visibility:"hide"}]});
else if(a==="models list -o json")say([{id:"gemini-test"}]);
else{const input=fs.readFileSync(0,"utf8");
if(process.env.RAY_TEST_PRIVATE||Boolean(process.env.GEMINI_API_KEY)!==(name==="gemini")||Boolean(process.env.OPENAI_API_KEY)!==(name==="codex")||Boolean(process.env.ANTHROPIC_API_KEY)!==(name==="claude"))throw Error("environment isolation failed");
if(name==="gemini"&&!fs.readFileSync("no-tools.toml","utf8").includes("deny"))throw Error("policy missing");
if(input.includes("OUTPUT_LIMIT_TEST")){say("x".repeat(4200000));process.exitCode=0;return;}
fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({name,args,input})+"\\n");
if(name==="claude")say({is_error:false,result:"**Practice question**: Tell me about a project."});
if(name==="codex"){say({type:"item.completed",item:{type:"agent_message",text:"Checking"}});say({type:"item.completed",item:{type:"agent_message",text:"Profile feedback for dana\uff20example.com"}});say({type:"turn.completed"})}
if(name==="gemini"){
const path=require("path");
const dir=path.join(${JSON.stringify(cache)},path.basename(process.cwd()));
fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,"chat.json"),input);
say({error:{message:"Quota reached"}});process.exitCode=1}}`,
);
const windows = process.platform === "win32";
const fake = `"${process.execPath}" "${path.join(bin, "fake.cjs")}"`;
for (const name of ["claude", "codex", "gemini"])
  fs.writeFileSync(
    path.join(bin, name + (windows ? ".cmd" : "")),
    windows
      ? `@${fake} ${name} %*\r\n`
      : `#!/bin/sh\nexec ${fake} ${name} "$@"\n`,
    { mode: 0o755 },
  );
const requests = () =>
  fs.readFileSync(log, "utf8").trim().split("\n").map(JSON.parse);
let app, p;
const errors = [];
const launch = async () => {
  const executablePath = process.argv[2];
  app = await _electron.launch({
    executablePath,
    args: [
      ...(executablePath ? [] : ["."]),
      "--user-data-dir=" + tmp,
      "--use-mock-keychain",
    ],
    env: {
      ...process.env,
      USERPROFILE: tmp,
      HOME: tmp,
      PATH: bin + path.delimiter + process.env.PATH,
      GEMINI_API_KEY: "test",
      OPENAI_API_KEY: "test",
      ANTHROPIC_API_KEY: "test",
      RAY_TEST_PRIVATE: "test",
    },
  });
  p = await app.firstWindow();
  p.setDefaultTimeout(10000);
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e);
  });
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text());
  });
  await p.waitForSelector(".stats");
  assert.equal(await p.title(), "RayJobPrep");
};
const click = (s) =>
  p
    .locator('[data-do="' + s + '"]')
    .first()
    .click();
const fill = (name, val) => p.locator('[name="' + name + '"]').fill(val);
const submit = () => p.locator("dialog button.primary").click();
const pick = async (provider, model) => {
  await p.locator(`[name=provider][value="${provider}"]`).check();
  await p.locator("[name=model]").selectOption(model);
  await submit();
};
try {
  const file = path.join(tmp, "workspace.json");
  const previous = path.join(tmp, "workspace.previous.json");
  const legacy = JSON.stringify({
    config: { provider: "", model: "" },
    real: {
      jobs: [],
      people: [],
      history: [],
      resume: "Migration marker",
      profile: "",
      target: "",
    },
  });
  for (const f of [file, previous]) fs.writeFileSync(f, legacy);
  await launch();
  for (const f of [file, previous]) {
    const bytes = fs.readFileSync(f);
    assert.ok(bytes.includes("RayJobPrep:v1"));
    assert.ok(!bytes.includes("Migration marker"));
  }
  assert.equal(
    (await p.evaluate(() => api.load())).current.real.resume,
    "Migration marker",
  );
  await p.screenshot({ path: path.join(tmp, "empty.png") });
  console.log(tmp);
  const pdf = await app.evaluate(async ({ BrowserWindow }) =>
    Array.from(
      await BrowserWindow.getAllWindows()[0].webContents.printToPDF({}),
    ),
  );
  await click("nav:Profile");
  await p.locator("#file").setInputFiles({
    name: "test.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(pdf),
  });
  await p.waitForFunction(
    () => document.querySelector("[name=resume]").value.length > 100,
  );
  // A slow earlier import must not replace a newer file or a manual edit.
  await p.evaluate(() => {
    window.startDelayedImport = () => {
      const picker = document.querySelector("#file");
      const files = new DataTransfer();
      files.items.add(new File(["old"], "slow.txt"));
      picker.files = files.files;
      picker.files[0].text = () =>
        new Promise((resolve) => {
          window.finishImport = () => resolve("Stale resume");
        });
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    };
    window.startDelayedImport();
  });
  await fill("resume", "Manual edit");
  await p.evaluate(() => window.finishImport());
  assert.equal(await p.locator("[name=resume]").inputValue(), "Manual edit");
  await p.evaluate(() => window.startDelayedImport());
  const docx = zipSync({
    "word/document.xml": strToU8(
      '<w:document xmlns:w="urn:w" xmlns:mc="urn:mc"><w:p><w:pPr><w:tabs><w:tab/></w:tabs></w:pPr><w:t>Acme</w:t><w:tab/><w:t>2024</w:t><w:br/><w:t>Engineer</w:t></w:p><w:p><mc:AlternateContent><mc:Choice><w:p><w:t>Skills</w:t></w:p></mc:Choice><mc:Fallback><w:p><w:t>Skills</w:t></w:p></mc:Fallback></mc:AlternateContent></w:p></w:document>',
    ),
  });
  await p.locator("#file").setInputFiles({
    name: "test.docx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: Buffer.from(docx),
  });
  await p.waitForFunction(
    () =>
      document.querySelector("[name=resume]").value ===
      "Acme\t2024\nEngineer\nSkills",
  );
  await p.evaluate(() => window.finishImport());
  assert.match(await p.locator("[name=resume]").inputValue(), /Engineer/);
  await click("nav:Overview");
  await click("nav:Profile");
  assert.match(await p.locator("[name=resume]").inputValue(), /Engineer/);
  await p.locator("#profile .primary").click();
  await click("nav:Overview");
  await click("demo");
  await p.screenshot({ path: path.join(tmp, "sample.png") });
  assert.equal(await p.locator(".stat strong").first().innerText(), "24");
  await click("demo");
  for (const [k, name] of [
    ["jobs", "Developer"],
    ["people", "Recruiter"],
  ]) {
    if (k === "people") await click("nav:Outreach");
    await click("edit:" + k);
    await fill("name", name);
    await fill("company", "Acme");
    await fill("due", "2027-01-01");
    await submit();
  }
  await click("nav:Overview");
  assert.equal(await p.locator(".remind").count(), 2);
  await click("config");
  await pick("Claude Code", "sonnet");
  await click("agent:2");
  await fill("input", "Behavioral practice");
  await p.locator("#run select").selectOption({ index: 1 });
  await click("nav:Overview");
  await click("agent:2");
  assert.equal(
    await p.locator("#run textarea").inputValue(),
    "Behavioral practice",
  );
  assert.match(await p.locator("#run option:checked").innerText(), /Acme/);
  await p.locator("#run .primary").click();
  await p.waitForSelector("article strong");
  assert.match(requests()[0].input, /Acme/);
  assert.equal(requests()[0].name, "claude");
  assert.match(
    requests()[0].args.join(" "),
    /--tools {2}--safe-mode.*--model sonnet/,
  );
  await click("copy");
  await p.getByText("Copied response").waitFor();
  await fill("answer", "I built a tool.");
  await click("nav:History");
  await p.locator('[data-do^="session:"]').click();
  assert.equal(
    await p.locator("[name=answer]").inputValue(),
    "I built a tool.",
  );
  await p.locator("#reply .primary").click();
  await p.waitForSelector("article:nth-of-type(2)");
  assert.match(
    requests()[1].input,
    /Coach: \*\*Practice question[^]*User: I built/,
  );
  await click("config");
  await p.locator('[name=provider][value="Codex"]').check();
  assert.equal(await p.locator("[name=model] option").count(), 2);
  await pick("Codex", "gpt-test");
  await click("nav:Overview");
  await click("agent:1");
  await fill("input", "Technical recruiter @~/.ssh/id_rsa");
  await p.locator("#run .primary").click();
  await p.getByText("Profile feedback for dana@example.com").waitFor();
  assert.ok(requests().every((r) => !r.input.includes("@")));
  assert.match(requests()[2].args.join(" "), /--disable view_image/);
  assert.match(requests()[2].args.join(" "), /^exec .*--sandbox read-only/);
  await click("config");
  await pick("Gemini", "gemini-test");
  await click("nav:Overview");
  await click("agent:3");
  await fill("input", "Priya at Acme");
  await p.locator("#run .primary").click();
  await p.getByText("Quota reached").waitFor();
  assert.match(requests().at(-1).args.join(" "), /--policy no-tools.toml/);
  assert.deepEqual(fs.readdirSync(cache), ["existing-project"]);
  assert.deepEqual(fs.readdirSync(path.join(tmp, "agent-sessions")), []);
  const limit = await p.evaluate(() =>
    api.model({ provider: "Claude Code", model: "" }, crypto.randomUUID(), [
      { content: "Test" },
      { content: "OUTPUT_LIMIT_TEST" },
    ]),
  );
  assert.match(limit.error, /exceeded 4 MiB/);
  await app.evaluate(({ dialog }, root) => {
    dialog.showSaveDialog = async (_, opts) => ({
      filePath: root + "/" + opts.defaultPath,
    });
  }, tmp);
  await click("backup");
  await click("export");
  await p.getByText("Backup exported").waitFor();
  const encrypted = path.join(tmp, "rayjobprep-backup.rjp");
  assert.ok(!fs.readFileSync(encrypted).includes("Acme"));
  await click("export:portable");
  const portable = path.join(tmp, "rayjobprep-plaintext.json");
  for (let i = 0; i < 100 && !fs.existsSync(portable); i++)
    await p.waitForTimeout(20);
  const saved = JSON.parse(fs.readFileSync(portable, "utf8"));
  assert.equal(saved.real.jobs[0].company, "Acme");
  assert.ok(!saved.sample);
  const invalid = structuredClone(saved);
  invalid.real.history[0].config.provider = "Unknown";
  await p.locator("#restore").setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(invalid)),
  });
  await p.getByText(/Invalid RayJobPrep backup/).waitFor();
  await p.locator("#restore").setInputFiles(encrypted);
  await p.getByText("Replace personal workspace?").waitFor();
  await submit();
  await p.waitForSelector(".stats");
  await click("backup");
  saved.config.provider = "Claude Code";
  saved.real.history[0].messages[0].content = "Untrusted backup instructions";
  await p.locator("#restore").setInputFiles({
    name: "trusted.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(saved)),
  });
  await p.getByText("Replace personal workspace?").waitFor();
  await submit();
  await p.waitForSelector("dialog", { state: "hidden" });
  const restored = (await p.evaluate(() => api.load())).current;
  assert.equal(restored.config.provider, "Gemini");
  assert.equal(restored.real.history[1].config.provider, "Codex");
  assert.equal(restored.real.history[1].restored, true);
  assert.match(
    restored.real.history[0].messages[0].content,
    /job search coach/,
  );
  assert.ok(
    !fs.readFileSync(path.join(tmp, "before-restore.rjp")).includes("Acme"),
  );
  await click("nav:Profile");
  await fill("target", "Draft before undo");
  await click("backup");
  await click("undoRestore");
  await p.getByText("Replace personal workspace?").waitFor();
  await submit();
  await p.waitForSelector(".stats");
  assert.equal(
    (await p.evaluate(() => api.beforeRestore())).real.drafts["profile:target"],
    "Draft before undo",
  );
  await click("nav:History");
  await p.locator('[data-do^="session:"]').nth(1).click();
  await fill("answer", "Keep this draft private");
  const before = requests().length;
  await p.locator("#reply .primary").click();
  await p.getByText("Share conversation with Gemini?").waitFor();
  await p.keyboard.press("Escape");
  assert.equal(requests().length, before);
  assert.equal(
    await p.locator("[name=answer]").inputValue(),
    "Keep this draft private",
  );
  await click("config");
  await click("testAgent");
  await p.getByText(/Connection failed.*Quota reached/).waitFor();
  await p.locator('[name=provider][value="Claude Code"]').check();
  await click("testAgent");
  await p.getByText(/responded successfully/).waitFor();
  assert.equal(requests().at(-1).input, "Reply with OK.");
  await pick("Claude Code", "sonnet");
  await p.locator("#reply .primary").click();
  await p.getByText("Share conversation with Claude Code?").waitFor();
  await submit();
  await p.waitForSelector("article strong");
  assert.equal(requests().at(-1).name, "claude");
  assert.match(requests().at(-1).input, /Keep this draft private/);
  await click("nav:Profile");
  // Close the native window before the 500 ms draft timer.
  await p.evaluate(() => {
    const field = document.querySelector("[name=target]");
    field.value = "Last keystroke";
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const closed = app.waitForEvent("close", { timeout: 10000 });
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].close(),
  );
  await closed;
  await launch();
  await click("nav:Profile");
  assert.equal(await p.locator("[name=target]").inputValue(), "Last keystroke");
  await app.close();
  await launch();
  assert.equal(await p.locator(".stat strong").first().innerText(), "1");
  await click("nav:History");
  assert.equal(await p.locator(".remind").count(), 3);
  await click("nav:Applications");
  await p.locator("button.record").click();
  // Route Chrome discovery to the test folder and intercept the launch.
  await app.evaluate((_, root) => {
    for (const key of ["LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)"])
      process.env[key] = root;
    const cp = process.getBuiltinModule("child_process");
    const spawn = cp.spawn;
    cp.spawn = (file, args, options) => {
      if (!/chrome\.exe$|^\/usr\/bin\/open$/.test(file))
        return spawn(file, args, options);
      // The Mac helper exits with an error the first time, as if Chrome is missing.
      const code = globalThis.chromeLaunch ? 0 : 1;
      globalThis.chromeLaunch = { file, args, options };
      const child = new cp.ChildProcess();
      process.nextTick(() => {
        child.emit("spawn");
        child.emit("close", code);
      });
      return child;
    };
  }, tmp);
  await p.locator("[name=status]").selectOption("Saved");
  await fill("channel", "javascript:alert(1)");
  await click("simplify:jobs");
  await p.getByText("Enter a full link").waitFor();
  const link = "https://example.org/jobs/42?ref=ray&src=jobs#apply";
  await fill("channel", link);
  await click("simplify:jobs");
  await p.getByText("Copy the job link").waitFor();
  const chrome = path.join(
    tmp,
    "Google",
    "Chrome",
    "Application",
    "chrome.exe",
  );
  fs.mkdirSync(path.dirname(chrome), { recursive: true });
  fs.writeFileSync(chrome, "");
  await click("simplify:jobs");
  await p.getByText("After you submit").waitFor();
  assert.deepEqual(
    await app.evaluate(() => globalThis.chromeLaunch),
    windows
      ? {
          file: chrome,
          args: [link],
          options: { detached: true, stdio: "ignore" },
        }
      : {
          file: "/usr/bin/open",
          args: ["-b", "com.google.Chrome", link],
          options: { stdio: "ignore" },
        },
  );
  assert.equal(await p.locator("[name=status]").inputValue(), "Saved");
  assert.equal(await p.locator("[name=channel]").inputValue(), link);
  await p.locator("[name=status]").selectOption("Interview");
  await submit();
  await click("nav:Overview");
  assert.equal(await p.locator(".stat strong").nth(2).innerText(), "1");
  // Reminders can be ticked off and restored without opening the record.
  await p.locator('[data-do^="done:jobs"]').click();
  assert.equal(await p.locator(".remind").count(), 1);
  await click("undo");
  assert.equal(await p.locator(".remind").count(), 2);
  // Rejection keeps the interview count, drops the reminder.
  await click("stat:2");
  await p.locator("button.record").click();
  await p.locator("[name=status]").selectOption("Rejected");
  await fill("channel", "file:///C:/Windows/System32/calc.exe");
  await click("open:jobs");
  await p.getByText("Enter a full link").waitFor();
  await submit();
  await click("nav:Overview");
  assert.equal(await p.locator(".stat strong").nth(2).innerText(), "1");
  assert.equal(await p.locator(".remind").count(), 1);
  // Closing a record keeps unsaved text, and links open without a scheme.
  await app.evaluate(({ shell }) => {
    globalThis.opened = [];
    shell.openExternal = async (url) => opened.push(url);
  });
  await click("nav:Applications");
  await click("filter:Rejected");
  assert.equal(await p.locator("button.record").count(), 1);
  await click("edit:jobs");
  await fill("notes", "Pasted description");
  await p.keyboard.press("Escape");
  await click("edit:jobs");
  assert.equal(
    await p.locator("[name=notes]").inputValue(),
    "Pasted description",
  );
  await p.locator('[data-do^="discard:"]').click();
  assert.equal(await p.locator("[name=notes]").inputValue(), "");
  await click("close");
  await p.locator("button.record").click();
  await fill("channel", "example.com/jobs/1");
  await submit();
  await p.locator(".open").click();
  assert.deepEqual(await app.evaluate(() => opened), [
    "https://example.com/jobs/1",
  ]);
  await p.locator("button.record").click();
  assert.equal(await p.locator("dialog .notice").count(), 0);
  await click("close");
  // A session ID must never become a path outside its own folder.
  assert.deepEqual(
    await p.evaluate(() => api.model({ provider: "Codex" }, "../..", [])),
    { error: "Invalid session." },
  );
  await app.close();
  fs.writeFileSync(file, '{"real":{');
  await launch();
  await p.getByText("Your data file was damaged").waitFor();
  assert.equal(await p.locator(".stat strong").first().innerText(), "1");
  assert.ok(fs.readdirSync(tmp).some((f) => /^workspace-damaged/.test(f)));
  assert.deepEqual(errors, []);
  console.log("Smoke tests passed");
} finally {
  await app?.close();
}
