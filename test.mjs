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
// When this file exists, the fake Claude answers with its contents.
const answer = path.join(tmp, "answer.md");
const cache = path.join(tmp, ".gemini", "tmp");
// For PROGRESS_name in a request, the fakes write name.0, name.1 and so on as
// each file appears, and exit after name.end, which holds the exit code.
const feed = path.join(tmp, "feed");
fs.mkdirSync(feed);
// Present while the stand-in Claude is on a plan that includes Fable.
const plan = path.join(tmp, "plan-max");
fs.mkdirSync(path.join(cache, "existing-project"), { recursive: true });
fs.mkdirSync(bin);
fs.writeFileSync(
  path.join(bin, "fake.cjs"),
  `const fs=require("fs");const [name,...args]=process.argv.slice(2);const a=args.join(" ");
const say=(v)=>console.log(typeof v==="string"?v:JSON.stringify(v));
if(a==="auth status")say({loggedIn:true,subscriptionType:fs.existsSync(${JSON.stringify(plan)})?"max":"pro"});
else if(a==="login status")say("Logged in");
else if(a==="debug models")say({models:[{slug:"gpt-test",visibility:"list",priority:1},{slug:"gpt-6.2-astra",visibility:"list",priority:2},{slug:"gpt-6.10-astra",visibility:"list",priority:3},{slug:"secret",visibility:"hide"}]});
else if(a==="models list -o json")say([{id:"gemini-test"},{id:"gemini-4-neon"}]);
else{const input=fs.readFileSync(0,"utf8");
if(process.env.RAY_TEST_PRIVATE||Boolean(process.env.GEMINI_API_KEY)!==(name==="gemini")||Boolean(process.env.OPENAI_API_KEY)!==(name==="codex")||Boolean(process.env.ANTHROPIC_API_KEY)!==(name==="claude"))throw Error("environment isolation failed");
if(name==="gemini"&&!fs.readFileSync("no-tools.toml","utf8").includes("deny"))throw Error("policy missing");
if(input.includes("OUTPUT_LIMIT_TEST")){say("x".repeat(4200000));process.exitCode=0;return;}
fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({name,args,input})+"\\n");
const marks=[...input.matchAll(/PROGRESS_([a-z]+)/g)];
if(marks.length){const at=require("path").join(${JSON.stringify(feed)},marks.at(-1)[1]+".");
for(let i=0;;){if(fs.existsSync(at+i)){fs.writeSync(1,fs.readFileSync(at+i));i++}
else if(fs.existsSync(at+"end")){process.exitCode=+fs.readFileSync(at+"end","utf8");return}
else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20)}}
if(name==="claude"&&input.includes("FAIL_TEST"))return say({type:"result",is_error:true,result:"Something broke"});
if(name==="claude"&&input.includes("PLAN_TEST"))say({type:"system",subtype:"model_fallback",original_model:"claude-fable-5-2",fallback_model:"claude-opus-5-6"});
if(name==="claude")say({type:"result",is_error:false,modelUsage:{m:{inputTokens:1200,outputTokens:300}},result:input.includes("SLOW_TEST")?(Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,60000),"late"):fs.existsSync(${JSON.stringify(answer)})?fs.readFileSync(${JSON.stringify(answer)},"utf8"):"**Practice question**: Tell me about a project."});
if(name==="codex"){say({type:"item.completed",item:{type:"agent_message",text:"Checking"}});say({type:"item.completed",item:{type:"agent_message",text:"Profile feedback for dana\uff20example.com"}});say({type:"turn.completed",usage:{input_tokens:2000,cached_input_tokens:500,output_tokens:100}})}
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
  // Small screens, such as build machines, would get the narrow layout.
  await p.setViewportSize({ width: 1340, height: 880 });
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e);
  });
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text());
    if (m.text().startsWith("Missing icon")) errors.push(m.text());
  });
  await p.waitForSelector("nav .active");
  assert.equal(await p.title(), "RayJobPrep");
};
const click = (s) =>
  p
    .locator('[data-do="' + s + '"]')
    .first()
    .click();
const fill = async (name, val) => {
  // Saved text opens as a preview.
  const field = p.locator('[name="' + name + '"]');
  if (await field.isHidden()) await click("editText:" + name);
  await field.fill(val);
};
const submit = () => p.locator("dialog button.primary").click();
const editRow = async () => {
  await p.locator("button.record b").first().click();
  await p.locator('#pane [data-do^="edit:"]').click();
};
const stored = () => p.evaluate(() => api.load()).then((v) => v.current);
const pick = async (provider, model) => {
  await p.locator(`[name=provider][value="${provider}"]`).check();
  await p.locator("[name=model]").selectOption(model);
  await submit();
};
// What people see while an agent works, from events the test hands out.
async function progress() {
  const counts = {};
  // Files appear whole, so a fake never reads half of one.
  const put = (name, data) => {
    fs.writeFileSync(path.join(feed, "new"), data);
    fs.renameSync(path.join(feed, "new"), path.join(feed, name));
  };
  const write = (name, data) => {
    counts[name] ??= 0;
    put(name + "." + counts[name]++, data);
  };
  const emit = (name, ...events) =>
    write(name, events.map((e) => JSON.stringify(e) + "\n").join(""));
  const end = (name, code = 0) => put(name + ".end", String(code));
  const stream = (event) => ({ type: "stream_event", event });
  const begin = stream({ type: "message_start" });
  const words = (text) =>
    stream({
      type: "content_block_delta",
      delta: { type: "text_delta", text },
    });
  const search = (query) => ({
    type: "assistant",
    message: {
      content: [{ type: "tool_use", name: "WebSearch", input: { query } }],
    },
  });
  const results = {
    type: "user",
    message: { content: [{ type: "tool_result", content: "SECRET PAGE" }] },
  };
  const result = (text, is_error = false) => ({
    type: "result",
    is_error,
    result: text,
  });
  const ask = async (name) => {
    await click("nav:AI tools");
    await click("agent:3");
    await fill("input", "PROGRESS_" + name);
    await p.locator("#run .primary").click();
    await p.locator(".partial").waitFor({ state: "attached" });
  };
  const title = p.locator(".pending b"),
    detail = p.locator(".pending p"),
    partial = p.locator(".partial article");
  const shows = (where, text) => where.filter({ hasText: text }).waitFor();
  const saved = async (name) =>
    (await stored()).real.history.find((s) =>
      s.messages[1].content.includes("PROGRESS_" + name),
    );
  // Before the first event, and for agents without any, nothing changes.
  await ask("first");
  assert.equal(await title.innerText(), "Claude Code is working");
  assert.match(await detail.innerText(), /^This can take a few minutes/);
  await p.evaluate(() => {
    window.spoken = [];
    new MutationObserver(() =>
      window.spoken.push(document.querySelector("#announce").textContent),
    ).observe(document.querySelector("#announce"), { childList: true });
  });
  emit("first", begin, search("Acme \uff20news <img src=x>\n\u202e today"));
  await shows(title, "Searching the web");
  assert.equal(
    await detail.innerText(),
    "Search 1: “Acme @news <img src=x> today”",
  );
  // Unknown and broken events are skipped. One event arrives in three parts.
  write(
    "first",
    '{broken\nnull\n[]\n7\n{"type":"stream_event","event":null}\n{"type":"assistant","message":{"content":[null]}}\n\n' +
      JSON.stringify(
        stream({ delta: { type: "text_delta", text: { a: 1 } } }),
      ) +
      "\n",
  );
  emit("first", results);
  await shows(title, "Reading results");
  emit("first", search("Acme funding"));
  await shows(detail, "Search 2: “Acme funding”");
  await click("nav:History");
  await shows(
    p.locator('#rows [data-do^="session:"] p'),
    "Searching the web for “Acme funding”",
  );
  await p.locator("#rows .task").first().locator(".item").click();
  await shows(detail, "Search 2: “Acme funding”");
  const split = Buffer.from(
    JSON.stringify(words("## Café\n\nDraft line one. ")) + "\n",
  );
  const middle = split.indexOf(0xc3) + 1;
  emit("first", results, begin);
  write("first", split.subarray(0, 20));
  write("first", split.subarray(20, middle));
  await p.waitForTimeout(400);
  assert.equal(await partial.count(), 0);
  write("first", split.subarray(middle));
  await shows(partial, "Draft line one.");
  assert.equal(await partial.locator("h2").innerText(), "Café");
  assert.equal(await title.innerText(), "Writing the answer");
  assert.equal(await detail.innerText(), "2 searches so far");
  // Long text grows below. It moves neither the page nor the focus, keeps
  // selected text, and a page the agent read cannot add markup or links.
  await p.locator(".context summary").focus();
  await p.evaluate(() =>
    getSelection().selectAllChildren(document.querySelector(".partial p")),
  );
  emit(
    "first",
    words(
      "\n\n<img src=x onerror=alert(1)><script>alert(1)</script> [Site](https://evil.example) me\uff20a.co\n\n" +
        Array.from({ length: 60 }, (_, i) => "Line " + i).join("\n\n"),
    ),
  );
  await shows(partial, "Line 59");
  assert.match(await partial.innerText(), /Site me@a\.co/);
  assert.equal(await partial.locator("a, img, script").count(), 0);
  const view = () =>
    p.evaluate(() => [
      document.querySelector("main").scrollTop,
      document.activeElement.tagName,
      String(getSelection()).trim(),
    ]);
  assert.deepEqual(await view(), [0, "SUMMARY", "Draft line one."]);
  await p.evaluate(() => (document.querySelector("main").scrollTop = 900));
  const line = (text) =>
    p
      .getByText(text, { exact: true })
      .evaluate((el) => Math.round(el.getBoundingClientRect().top));
  const before = await line("Line 25");
  emit("first", words("\n\n[Half a link](https://exam"));
  await shows(partial, "Half a link");
  assert.doesNotMatch(await partial.innerText(), /exam/);
  assert.equal(await line("Line 25"), before);
  assert.deepEqual(await p.evaluate(() => window.spoken), [
    "Searching the web",
    "Writing the answer",
  ]);
  // Nothing unfinished is saved, even when something else saves.
  const open = await saved("first");
  assert.equal(open.messages.length, 2);
  assert.match(open.error, /Interrupted/);
  assert.doesNotMatch(JSON.stringify(await stored()), /Draft line|SECRET/);
  // The saved answer is the agent's final text, not the pieces. The line
  // being read stays where it is.
  const final =
    "Final.\n\n" +
    Array.from({ length: 60 }, (_, i) => "Line " + i).join("\n\n");
  emit("first", result(final));
  end("first");
  await p.getByText("Send reply").waitFor();
  assert.equal((await saved("first")).messages[2].content, final);
  assert.equal(await p.locator(".partial, .pending").count(), 0);
  assert.ok(Math.abs((await line("Line 25")) - before) <= 1);
  // A reply leaves room below, so its text is visible without scrolling.
  await fill("answer", "PROGRESS_reply");
  await p.locator("#reply .primary").click();
  await p.locator(".partial").waitFor({ state: "attached" });
  const at = await p.evaluate(() => document.querySelector("main").scrollTop);
  emit("reply", begin, words("A reply"));
  await shows(partial, "A reply");
  assert.ok(
    await partial.evaluate(
      (el) => el.getBoundingClientRect().bottom < innerHeight,
    ),
  );
  assert.equal(
    await p.evaluate(() => document.querySelector("main").scrollTop),
    at,
  );
  // Stopping drops the text at once, and late events change nothing.
  emit("reply", words(" that is never finished"));
  await shows(partial, "never finished");
  const stopped = Date.now();
  await click("stop");
  await p.locator(".failed").getByText("Stopped", { exact: true }).waitFor();
  assert.ok(Date.now() - stopped < 5000);
  assert.equal(await p.locator(".partial").count(), 0);
  assert.equal((await saved("first")).messages.length, 4);
  assert.doesNotMatch(JSON.stringify(await stored()), /never finished/);
  assert.deepEqual(fs.readdirSync(path.join(tmp, "agent-sessions")), []);
  // A failure partway shows the error, without the text so far.
  await ask("failing");
  emit("failing", begin, words("Half an answer"));
  await shows(partial, "Half an answer");
  emit("failing", result("Usage limit reached", true));
  end("failing", 1);
  await p.locator(".failed").getByText("Usage limit reached").waitFor();
  assert.equal(await p.getByText("Half an answer").count(), 0);
  assert.doesNotMatch(JSON.stringify(await stored()), /Half an answer/);
  // So does a program that ends without a result.
  await ask("crash");
  emit("crash", begin, words("Cut off"));
  await shows(partial, "Cut off");
  end("crash", 1);
  await p.locator(".failed").getByText("returned no answer").waitFor();
  assert.equal((await saved("crash")).messages.length, 2);
  // Sessions running together keep their own progress.
  await ask("one");
  await ask("two");
  emit("one", begin, words("Text of one"));
  emit("two", begin, search("only two"));
  await shows(title, "Searching the web");
  assert.equal(await partial.count(), 0);
  await click("nav:History");
  const rows = p.locator("#rows .task .item p");
  await shows(rows, "Searching the web for “only two”");
  await shows(rows, "Writing the answer");
  await rows.filter({ hasText: "Writing the answer" }).click();
  await shows(partial, "Text of one");
  emit("two", result("Answer two"));
  end("two");
  await p.locator("output").getByText("is ready").waitFor();
  assert.equal(await partial.innerText(), "Text of one");
  emit("one", result("Answer one"));
  end("one");
  await p.getByText("Send reply").waitFor();
  assert.equal((await saved("one")).messages[2].content, "Answer one");
  assert.equal((await saved("two")).messages[2].content, "Answer two");
  // Codex names a search after it ran, and sends its answer in one piece.
  await click("config");
  await pick("Codex", "gpt-test");
  await ask("codex");
  const item = (type, item) => ({ type: "item." + type, item });
  const note = { type: "agent_message", text: "I will search first." };
  emit("codex", { type: "turn.started" }, item("completed", note));
  await shows(partial, "I will search first.");
  emit("codex", item("started", { type: "web_search", query: "" }));
  await shows(title, "Searching the web");
  assert.equal(await partial.count(), 0);
  emit(
    "codex",
    item("completed", {
      type: "web_search",
      query: "Acme",
      action: { type: "search", query: "Acme" },
      results: [{ snippet: "SECRET PAGE" }],
    }),
  );
  await shows(detail, "Search 1: “Acme”");
  assert.equal(await title.innerText(), "Reading results");
  emit("codex", item("completed", { type: "agent_message", text: "Done" }));
  await shows(partial, "Done");
  emit("codex", { type: "turn.completed" });
  end("codex");
  await p.getByText("Send reply").waitFor();
  assert.equal((await saved("codex")).messages[2].content, "Done");
  // The next message can be written while an answer is on its way.
  await ask("queued");
  const reply = p.locator("[name=answer]");
  await reply.fill("Wrong PROGRESS_early");
  await p.getByRole("button", { name: "Send when done" }).click();
  await p.locator(".said.next").getByText("Wrong PROGRESS_early").waitFor();
  await click("next-edit");
  assert.equal(await reply.inputValue(), "Wrong PROGRESS_early");
  await reply.fill("Then PROGRESS_after");
  await p.getByRole("button", { name: "Send when done" }).click();
  await p.screenshot({ path: path.join(tmp, "next-message.png") });
  await reply.fill("Still typing");
  const sentBefore = requests().length;
  emit("queued", item("completed", { type: "agent_message", text: "First" }));
  emit("queued", { type: "turn.completed" });
  end("queued");
  // It goes out by itself, and what was being typed stays in the box.
  await p.locator("article", { hasText: "First" }).waitFor();
  for (let i = 0; i < 100 && requests().length === sentBefore; i++)
    await p.waitForTimeout(50);
  assert.equal(requests().length, sentBefore + 1);
  assert.match(
    requests().at(-1).input,
    /Coach: First\s+User: Then PROGRESS_after/,
  );
  assert.equal(await reply.inputValue(), "Still typing");
  assert.ok(await reply.evaluate((el) => el === document.activeElement));
  // A halted answer never sends it.
  await p.getByRole("button", { name: "Send when done" }).click();
  await click("stop");
  await p.getByText("Your next message was not sent.").waitFor();
  assert.equal(requests().length, sentBefore + 1);
  const halted = await saved("queued");
  assert.equal(halted.next, undefined);
  assert.equal(halted.messages.length, 4);
  assert.equal(
    (await p.evaluate(() => api.load())).current.real.drafts[
      "reply:" + halted.id
    ],
    "Still typing",
  );
  // Gemini answers in one piece and keeps the plain spinner and timer.
  await click("config");
  await pick("Gemini", "gemini-test");
  await ask("gemini");
  write("gemini", "{");
  await p.waitForTimeout(500);
  assert.equal(await title.innerText(), "Gemini is working");
  assert.match(await detail.innerText(), /^This can take a few minutes/);
  assert.match(await p.locator(".pending time").innerText(), /^0:0\d$/);
  write("gemini", '"response":"Hello"}');
  end("gemini");
  await p.getByText("Send reply").waitFor();
  assert.equal((await saved("gemini")).messages[2].content, "Hello");
  await click("config");
  await pick("Claude Code", "claude-sonnet-5-6");
}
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
  // A file with real layout: bullets wrap, columns line up, links are hidden.
  const sheet = await app.evaluate(async ({ BrowserWindow }) => {
    const win = new BrowserWindow({ show: false });
    await win.loadURL(
      "data:text/html;charset=utf-8," +
        encodeURIComponent(
          '<body style="font:14px Arial;width:600px"><h1>Jane Doe</h1><p><a href="https://www.linkedin.com/in/jane-doe-42?trk=x">LinkedIn</a></p><h2>EXPERIENCE</h2><div style="display:flex;justify-content:space-between"><span>Engineer, Acme</span><span>2021 to 2024</span></div><div style="display:flex;gap:12px"><span>•</span><span>Led the migration of fourteen services to Kubernetes and cut the deploy time of every team from forty minutes to six</span></div><div style="display:flex;gap:12px"><span>•</span><span>Wrote runbooks</span></div></body>',
        ),
    );
    const bytes = Array.from(await win.webContents.printToPDF({}));
    win.destroy();
    return bytes;
  });
  await p.locator("#file").setInputFiles({
    name: "layout.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(sheet),
  });
  await p.getByText("and your LinkedIn link").waitFor();
  const imported = await p.locator("[name=resume]").inputValue();
  assert.match(imported, /^Jane Doe\n/);
  assert.match(imported, /\nEngineer, Acme\t2021 to 2024\n/);
  assert.match(
    imported,
    /^- Led the migration of fourteen services to Kubernetes and cut the deploy time of every team from forty minutes to six$/m,
  );
  assert.match(imported, /^- Wrote runbooks$/m);
  assert.equal(
    await p.locator("[name=linkedin]").inputValue(),
    "https://www.linkedin.com/in/jane-doe-42/",
  );
  // The text version shows briefly, then the real page takes its place.
  await p.locator(".desk .leaf canvas").first().waitFor();
  const preview = await p.evaluate(async (text) => {
    const { readable } = await import("./resume.js");
    const el = document.createElement("div");
    el.innerHTML = readable(text, (s) => s);
    return [
      el.querySelectorAll("li").length,
      el.querySelector("h3")?.textContent,
    ];
  }, imported);
  assert.deepEqual(preview, [2, "EXPERIENCE"]);
  await p.screenshot({ path: path.join(tmp, "profile.png") });
  // Word keeps bullets as settings and links in a separate file.
  await p.locator("#file").setInputFiles({
    name: "list.docx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: Buffer.from(
      zipSync({
        "word/document.xml": strToU8(
          '<w:document xmlns:w="urn:w"><w:p><w:t>Engineer</w:t></w:p><w:p><w:pPr><w:numPr/></w:pPr><w:t>Built billing</w:t></w:p></w:document>',
        ),
        "word/_rels/document.xml.rels": strToU8(
          '<Relationships><Relationship Target="https://linkedin.com/in/other"/></Relationships>',
        ),
      }),
    ),
  });
  await p.waitForFunction(
    () =>
      document.querySelector("[name=resume]").value ===
      "Engineer\n- Built billing",
  );
  // A link that is already there is kept.
  assert.match(await p.locator("[name=linkedin]").inputValue(), /jane-doe-42/);
  // Saving the resume moves on to the agent, then to finding roles.
  await p.locator("#profile .primary").click();
  await p.locator("dialog [name=provider]").first().waitFor();
  assert.equal(await p.locator("[name=model]").inputValue(), "claude-opus-5-6");
  // This plan has no Fable, so it is offered with a warning and never chosen.
  const models = () =>
    p
      .locator("[name=model] option")
      .evaluateAll((list) => list.map((x) => x.textContent));
  assert.match((await models())[0], /Opus 5\.6, strongest on your plan/);
  assert.match((await models()).at(-1), /Fable 5\.2, may cost extra/);
  await p.locator('[name=provider][value="Codex"]').check();
  assert.match((await models())[0], /^gpt-6\.10-astra/);
  await p.locator('[name=provider][value="Gemini"]').check();
  assert.match((await models())[0], /^gemini-4-neon/);
  fs.writeFileSync(plan, "");
  await p.locator("dialog").getByText("Check again").click();
  await p
    .locator("[name=model]")
    .getByText("Fable")
    .waitFor({ state: "attached" });
  await p.waitForFunction(() =>
    /Fable 5\.2, strongest/.test(
      document.querySelector("[name=model] option").textContent,
    ),
  );
  assert.equal(
    await p.locator("[name=model]").inputValue(),
    "claude-fable-5-2",
  );
  fs.rmSync(plan);
  await p.locator("[name=model]").selectOption("claude-sonnet-5-6");
  assert.doesNotMatch(await p.locator("[name=model]").innerText(), /Default/);
  await submit();
  await p.getByRole("heading", { name: "Find roles", level: 1 }).waitFor();
  assert.match(
    await p.locator("aside .model").innerText(),
    /Claude Code · Sonnet 5\.6/,
  );
  await fill("target", "Platform Engineer");
  await fill("input", "Remote in the US");
  await p.screenshot({ path: path.join(tmp, "find.png") });
  fs.writeFileSync(
    answer,
    "I searched for remote platform roles.\n\n| Role | Company | Location | Pay | Posted | Link | Why it fits |\n|---|---|---|---|---|---|---|\n| Platform Engineer | Globex | Remote | Unknown | Dec 20 | [Posting](https://jobs.example.com/globex/7) | Same stack |\n| SRE | Initech | Austin | $150k | Unknown | https://jobs.example.com/initech/9 | On-call work |\n| Ghost | Nowhere | Unknown | Unknown | Unknown | [x](javascript:alert(1)) | None |",
  );
  await p.locator("#run .primary").click();
  await p.getByText("3 roles found").waitFor();
  await p.screenshot({ path: path.join(tmp, "roles.png") });
  const search = requests().at(-1);
  assert.match(
    search.args.join(" "),
    /--tools WebSearch --allowedTools WebSearch --safe-mode/,
  );
  assert.match(search.input, /Platform Engineer/);
  // Nothing personal goes along with a web search.
  assert.doesNotMatch(search.input, /Built billing|jane-doe/);
  assert.equal(await p.locator('[data-do^="role-link:"]').count(), 2);
  await click("save-role:2:0");
  await p.getByText("Platform Engineer at Globex saved").waitFor();
  assert.equal(await p.locator('[data-do^="save-role:"]').count(), 2);
  const [saved1] = (await stored()).real.jobs;
  assert.equal(saved1.status, "Saved");
  assert.equal(saved1.channel, "https://jobs.example.com/globex/7");
  assert.equal(saved1.pay, "");
  assert.equal(saved1.notes, "");
  await click("save-roles:2");
  assert.equal((await stored()).real.jobs.length, 3);
  await click("undo:1");
  assert.equal((await stored()).real.jobs.length, 1);
  // Research sends the company and only the text on the form.
  await p.locator('[data-do^="show:jobs:"]').click();
  await p.locator('#pane [data-do^="apply:"]').waitFor();
  await p.locator('#pane [data-do^="prepare:"]').click();
  await fill("input", "Public posting text");
  fs.writeFileSync(
    answer,
    "Globex builds rockets. It raised money in May.\n\n## Cheat sheet\n\n- Sells rockets ([Globex blog](https://globex.example.com/blog), May 2026)\n- Bad [link](javascript:alert(1))",
  );
  await p.locator("#run .primary").click();
  await p.locator("article a[href]").waitFor();
  await p.screenshot({ path: path.join(tmp, "research.png") });
  const research = requests().at(-1);
  assert.match(research.args.join(" "), /--tools WebSearch/);
  assert.match(research.input, /Globex[^]*Public posting text/);
  assert.doesNotMatch(research.input, /Built billing|jane-doe/);
  assert.equal(await p.locator("article a[href]").count(), 1);
  await app.evaluate(({ shell }) => {
    globalThis.opened = [];
    shell.openExternal = async (url) => opened.push(url);
  });
  await p.locator("article a[href]").click();
  assert.deepEqual(await app.evaluate(() => opened), [
    "https://globex.example.com/blog",
  ]);
  await click("nav:Applications");
  await p.locator("button.record b").first().click();
  await p
    .locator("#pane")
    .getByText("Globex builds rockets.")
    .first()
    .waitFor();
  await p.screenshot({ path: path.join(tmp, "pane.png") });
  // The answer becomes a cheat sheet that shows which facts lack a source.
  const year = new Date().getFullYear();
  fs.writeFileSync(
    answer,
    `Globex builds rockets for small satellites.

## At a glance
- **Product:** Reusable rockets [Globex, March ${year}](https://blog.globex.com/rockets)
- **Customers:** Forty operators
- **Funding:** Raised $5M [Old News, 2019](https://news.example.com/a)
- **Size:** 90 people [Directory, date unknown](https://directory.example.com/globex)
- **Competitors:** Unknown

## Recent news
- **May:** Opened a test site [Globex, January ${year}](https://globex.com/site)

## Questions to ask
- How has the test site changed your work?

Sources:
- [Globex](https://globex.com/repeated)`,
  );
  await p.locator('#pane [data-do^="prepare:"]').click();
  await p.locator("#run .primary").click();
  const cheat = p.locator(".brief");
  await cheat.waitFor();
  const shownSheet = await cheat.innerText();
  assert.match(
    shownSheet,
    /5 facts: 2 link to Globex's own site, 1 has no source, 1 has no date, 1 is over 18 months old/,
  );
  assert.match(shownSheet, /Forty operators\s*No source/);
  assert.match(shownSheet, /From 2019/);
  assert.equal(await cheat.locator('a[href*="repeated"]').count(), 0);
  await p.screenshot({ path: path.join(tmp, "cheat-sheet.png") });
  // With nobody at the company yet, writing starts with a linked contact.
  await p.locator('[data-do^="reach:"]').click();
  assert.equal(await p.locator("dialog [name=company]").inputValue(), "Globex");
  await fill("name", "Kim");
  await fill("notes", "Met at a meetup");
  await submit();
  await click("nav:History");
  await p.locator('[data-do^="session:"]').first().click();
  await p.locator('[data-do^="reach:"]').click();
  const draft = await p.locator("#run textarea").inputValue();
  // Only facts with a dated source are suggested for a message.
  assert.match(draft, /^Kim at Globex\nMet at a meetup\n\nAbout Globex/);
  assert.match(draft, /Globex builds rockets/);
  assert.match(draft, /- May: Opened a test site$/);
  assert.doesNotMatch(draft, /Forty|https?:/);
  const checks = await p.evaluate(async () => {
    const m = await import("./research.js");
    const message = (content) => ({ role: "assistant", content });
    return {
      own: [
        ["blog.acme.com", "Acme, Inc."],
        ["acme.co.uk", "Acme"],
        ["acme.jobs.com", "Acme"],
        ["notacme.com", "Acme"],
      ].map(([host, name]) => m.ownSite(host, name)),
      // An unexpected section must not disappear.
      other: m.brief(
        message(
          "Hi\n\n## At a glance\n- a\n\n## Recent news\n- b\n\n## Salary\n- c",
        ),
        "Acme",
      ),
      plain: m.brief(message("Just text"), "Acme"),
    };
  });
  assert.deepEqual(checks, {
    own: [true, true, false, false],
    other: null,
    plain: null,
  });
  await click("nav:Outreach");
  await p.locator("button.record b").click();
  await p.locator('#pane [data-do^="edit:"]').click();
  await p.locator('[data-do^="delete:people"]').click();
  await submit();
  // A review builds the whole resume, with the reason for each change.
  fs.writeFileSync(
    answer,
    "Good start.\n\n| Bullet | Score | What is missing | Rewrite | Reason |\n|---|---|---|---|---|\n| Built billing | 4 | Result | Built the billing service for the whole company | Shows ownership |",
  );
  await click("nav:AI tools");
  await click("agent:0");
  assert.equal(await p.locator("#run .paper li").innerText(), "Built billing");
  await p.locator("#run .primary").click();
  await p.getByText("Why this works better:").waitFor();
  await click("markup:changes");
  assert.match(
    await p.locator(".desk .paper").innerText(),
    /^Engineer\s+1\s*Built the billing service for the whole company$/,
  );
  await click("copySuggested");
  await p.getByText("Resume copied").waitFor();
  await click("acceptAll");
  await p.getByText("1 change accepted").waitFor();
  const kept = async () => (await stored()).real.resume;
  assert.equal(
    await kept(),
    "Engineer\n- Built the billing service for the whole company",
  );
  await click("undo");
  assert.equal(await kept(), "Engineer\n- Built billing");
  // The interview tools are gone, company research took their place.
  await click("nav:AI tools");
  await p.screenshot({ path: path.join(tmp, "tools.png") });
  for (const i of [2, 4, 5])
    assert.equal(await p.locator(`main [data-do="agent:${i}"]`).count(), 0);
  await p.keyboard.press("Control+k");
  await p.locator("#find").fill("mock interview");
  await p.getByText("No matches.").waitFor();
  await p.keyboard.press("Escape");
  // A backup with the new fields and sessions restores.
  const exported = await stored();
  assert.equal(
    await p.evaluate(
      async ({ config, real }) => {
        const { validateBackup } = await import("./backup.js");
        try {
          validateBackup({ config, real });
          return "ok";
        } catch (e) {
          return e.message;
        }
      },
      { config: exported.config, real: exported.real },
    ),
    "ok",
  );
  // The rest of this test starts from an empty workspace.
  fs.rmSync(answer);
  await p.evaluate(async () => {
    const { current } = await api.load();
    Object.assign(current.real, { jobs: [], history: [], drafts: {} });
    await api.save(current);
  });
  await app.close();
  fs.rmSync(log);
  await launch();
  await click("demo");
  await p.screenshot({ path: path.join(tmp, "sample.png") });
  assert.equal(await p.locator(".stat strong").first().innerText(), "24");
  await click("demo");
  for (const [k, name] of [
    ["jobs", "Developer"],
    ["people", "Recruiter"],
  ]) {
    await click(k === "people" ? "nav:Outreach" : "nav:Applications");
    await click("edit:" + k);
    // A new role has not been applied to until someone says so.
    if (k === "jobs") {
      assert.equal(await p.locator("[name=status]").inputValue(), "Saved");
      await p.locator("[name=status]").selectOption("Applied");
    }
    await fill("name", name);
    await fill("company", "Acme");
    await fill("due", "2027-01-01");
    await submit();
  }
  await click("nav:Overview");
  assert.equal(await p.locator(".remind").count(), 2);
  await click("config");
  await pick("Claude Code", "claude-sonnet-5-6");
  await click("nav:AI tools");
  await click("agent:3");
  await fill("input", "Behavioral practice");
  await p.locator("#run select").selectOption({ index: 1 });
  await click("nav:Overview");
  await click("nav:AI tools");
  await click("agent:3");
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
    /--tools {2}--safe-mode.*--model claude-sonnet-5-6/,
  );
  await click("copy");
  await p.getByText("Copied response").waitFor();
  await fill("answer", "I built a tool.");
  await click("nav:History");
  await p.locator('[data-do^="session:"]').first().click();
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
  assert.equal(await p.locator("[name=model] option").count(), 3);
  await pick("Codex", "gpt-test");
  await click("nav:Overview");
  await click("nav:AI tools");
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
  await click("nav:AI tools");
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
  await pick("Claude Code", "claude-sonnet-5-6");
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
  await editRow();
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
  await p.getByText("Did you submit to Acme?").waitFor();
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
  // Opening Chrome saves the link but never claims the role was applied to.
  await p.locator("dialog footer").getByText("Not yet").click();
  await p.locator("#pane").getByText("Did you submit").waitFor();
  const opened = (await stored()).real.jobs[0];
  assert.equal(opened.status, "Saved");
  assert.equal(opened.channel, link);
  await p.locator('#pane [data-do^="edit:"]').click();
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
  await editRow();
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
  await editRow();
  await fill("channel", "example.com/jobs/1");
  await submit();
  await p.locator("#rows .open").click();
  assert.deepEqual(await app.evaluate(() => opened), [
    "https://example.com/jobs/1",
  ]);
  await editRow();
  assert.ok(!(await p.locator("#edited").isVisible()));
  await click("close");
  // The profile opens in Chrome, where LinkedIn is already signed in.
  await click("nav:Profile");
  await fill("linkedin", "linkedin.com/in/jane-doe?trk=mail");
  await click("linkedin");
  await p.waitForTimeout(200);
  assert.equal(
    await app.evaluate(() => globalThis.chromeLaunch.args.at(-1)),
    "https://www.linkedin.com/in/jane-doe/",
  );
  await click("revert");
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
  // The sample workspace covers the list, review and AI handoff workflows.
  await click("backup");
  await click("demo");
  const count = async (name) =>
    Number(
      await p.locator(`.tabs [data-do="filter:${name}"] span`).innerText(),
    );
  await click("nav:Applications");
  const interviews = await count("Interview");
  const status = p.locator("select.status").first();
  const original = await status.inputValue();
  await status.selectOption("Interview");
  assert.equal(await count("Interview"), interviews + 1);
  await click("undo");
  assert.equal(await count("Interview"), interviews);
  assert.equal(await status.inputValue(), original);
  // Sending a saved role dates it today. Undo brings the old date back.
  await p.locator("button.record b").nth(5).click();
  await p.locator('#pane [data-do^="edit:"]').click();
  await p.locator("[name=status]").selectOption("Saved");
  await fill("date", "2020-02-02");
  await submit();
  await click("filter:Saved");
  const old = p.locator("#rows .line").filter({ hasText: "2020" });
  await click("close-pane");
  await old.locator("select.status").selectOption("Applied");
  await p.locator("output").getByText("dated today").waitFor();
  assert.equal(await old.count(), 0);
  await click("undo");
  assert.equal(await old.count(), 1);
  await click("filter:");
  // Shift selects a range, and bulk edits undo together.
  await p.locator("[data-pick]").nth(1).click();
  await p
    .locator("[data-pick]")
    .nth(4)
    .click({ modifiers: ["Shift"] });
  await p.locator(".bulk", { hasText: "4 selected" }).waitFor();
  await p.locator('[data-bulk="due"]').selectOption("In a week");
  await p.getByText("Next step for 4 records").waitFor();
  await click("undo");
  await p.locator("[data-pick]").nth(1).click();
  await p.locator("[data-pick]").nth(2).click();
  await click("removeAll");
  await submit();
  assert.equal(await p.locator("button.record").count(), 24);
  await click("undo");
  assert.equal(await p.locator("button.record").count(), 26);
  await click("sort:company");
  assert.match(await p.locator("button.record").first().innerText(), /Airbnb/);
  // Arrow keys move between rows, and the palette opens a record.
  // A selected record that leaves the list is no longer part of a bulk action.
  await click("filter:Applied");
  await p.locator("[data-pick]").nth(1).click();
  await p.locator("[data-pick]").nth(2).click();
  await p.locator("select.status").first().selectOption("Rejected");
  await p.locator(".bulk", { hasText: "1 selected" }).waitFor();
  await click("undo");
  await click("filter:");
  // Undo of a status change is withdrawn once the record is saved again.
  const first = p.locator("button.record").first();
  const editFirst = async () => {
    await first.locator("b").click();
    await p.locator('#pane [data-do^="edit:"]').click();
  };
  await p.locator("select.status").first().selectOption("Screening");
  await editFirst();
  await fill("notes", "Written after the status change");
  await submit();
  assert.equal(await p.locator('[data-do="undo"]').count(), 0);
  // Finishing a step leaves a dated line in the timeline.
  await editFirst();
  await fill("next", "Call Priya");
  await click("soon:Tomorrow");
  await submit();
  await click("nav:Overview");
  await p
    .locator(".task", { hasText: "Call Priya" })
    .locator('[data-do^="done:"]')
    .click();
  await p.getByText("Follow up in a week").click();
  await p.getByText("Follow-up set for").waitFor();
  await click("nav:Applications");
  await first.locator("b").click();
  assert.match(
    await p.locator(".timeline").innerText(),
    /Today\s+Done: Call Priya/,
  );
  await click("close-pane");
  await p.locator("button.record").first().focus();
  await p.keyboard.press("ArrowDown");
  assert.ok(
    await p
      .locator("button.record")
      .nth(1)
      .evaluate((el) => el === document.activeElement),
  );
  await p.keyboard.press("Control+k");
  await p.locator("#find").fill("linear senior");
  await p.keyboard.press("Enter");
  assert.match(await p.locator(".pane-head").innerText(), /Linear/);
  await p.keyboard.press("Escape");
  assert.equal(await p.locator(".pane-head").count(), 0);
  // A reviewed rewrite reaches the saved resume only without open questions.
  await click("nav:History");
  await p.locator('[data-do^="session:"]').first().click();
  const waiting = () => p.locator(".suggestion").count();
  assert.equal(await waiting(), 3);
  assert.match(
    await p.locator(".suggestion").first().innerText(),
    /High priority/,
  );
  assert.ok((await p.locator(".diff del").count()) > 0);
  await click("markup:changes");
  assert.equal(await p.locator(".paper .region").count(), 4);
  assert.ok((await p.locator(".paper mark").count()) > 2);
  assert.equal(await p.locator('[data-do="acceptAll"]').count(), 0);
  await p.screenshot({ path: path.join(tmp, "suggested-sample.png") });
  await click("review:open");
  await click("accept:2.0");
  await submit();
  assert.ok(await p.locator("dialog").isVisible());
  await fill("bullet", "Rebuilt invoicing and cut failures by 12%");
  await submit();
  await p.getByText("Resume updated in your profile").waitFor();
  assert.equal(await waiting(), 2);
  const resume = async () => (await stored()).sample.resume;
  assert.match(await resume(), /- Rebuilt invoicing and cut failures by 12%$/m);
  await click("undo");
  assert.equal(await waiting(), 3);
  assert.match(await resume(), /- Worked on the billing service$/m);
  // Undo takes back the bullet, not what was typed afterwards.
  await click("accept:2.0");
  await fill("bullet", "Rebuilt invoicing");
  await submit();
  await click("nav:Profile");
  const typing = p.locator("[name=resume]");
  await fill("resume", (await typing.inputValue()) + "\n- Later typing");
  await p.waitForFunction(() =>
    api.load().then((v) => v.current.sample.drafts["profile:resume"]),
  );
  await click("undo");
  assert.match(
    await typing.inputValue(),
    /- Worked on the billing service\n[^]*- Later typing$/,
  );
  await click("revert");
  await click("nav:History");
  await p.locator('[data-do^="session:"]').first().click();
  // Dismissed suggestions stay dismissed after leaving the session.
  await click("reject:2.0");
  await click("nav:History");
  await p.getByText("2 to review").waitFor();
  await p.locator('[data-do^="session:"]').first().click();
  assert.equal(await waiting(), 2);
  await click("review:dismissed");
  await click("reopen:2.0");
  await click("review:open");
  assert.equal(await waiting(), 3);
  // Keys on a closed status menu save nothing.
  await click("nav:Applications");
  const menu = p.locator("select.status").first();
  const value = await menu.inputValue();
  await menu.focus();
  for (const key of ["End", "Home", "ArrowRight", "r"])
    await p.keyboard.press(key);
  assert.equal(await menu.inputValue(), value);
  // Done keeps unsaved notes, and a double click changes one task only.
  await editRow();
  await fill("next", "Email Sam");
  await click("soon:Tomorrow");
  await submit();
  await editRow();
  await fill("notes", "Half-written");
  await p.keyboard.press("Escape");
  await p.getByText("Draft kept").waitFor();
  await click("nav:Overview");
  const due = await p.locator(".task").count();
  await p
    .locator(".task", { hasText: "Email Sam" })
    .locator('[data-do^="done:"]')
    .dblclick();
  assert.equal(await p.locator(".task").count(), due - 1);
  await click("nav:Applications");
  await editRow();
  assert.equal(
    await p.locator("dialog [name=notes]").inputValue(),
    "Half-written",
  );
  assert.match(await p.locator(".timeline").innerText(), /Done: Email Sam/);
  await p.locator('[data-do^="discard:"]').click();
  await click("close");
  // Only a whole bullet that appears once can be replaced.
  for (const [text, buttons] of [
    ["Responsible for on-call rotation across 3 teams", 0],
    ["Responsible for on-call\n- Responsible for on-call", 0],
    ["Responsible for on-call\n  across three regions", 0],
    ["Responsible for on-call", 1],
  ]) {
    await click("nav:Profile");
    await fill("resume", "- " + text);
    await p.locator("#profile .primary").click();
    await click("nav:History");
    await p.locator('[data-do^="session:"]').first().click();
    assert.equal(await p.locator('[data-do="accept:2.2"]').count(), buttons);
  }
  // Undo never crosses from the sample into the personal workspace.
  const personal = (await p.evaluate(() => api.load())).current.real.resume;
  await click("accept:2.2");
  await fill("bullet", "Ran on-call for 9 services");
  await submit();
  await p.locator('[data-do="undo"]').waitFor();
  await click("demo");
  assert.equal(await p.locator('[data-do="undo"]').count(), 0);
  assert.equal(
    (await p.evaluate(() => api.load())).current.real.resume,
    personal,
  );
  await click("backup");
  await click("demo");
  // Profile edits stay marked until saved.
  await click("nav:Profile");
  await fill("target", "Staff Engineer");
  await p.getByText("Unsaved changes").waitFor();
  await click("nav:AI tools");
  await p.getByText("Your profile has unsaved changes").waitFor();
  await click("nav:Profile");
  await click("revert");
  assert.equal(
    await p.locator("[name=target]").inputValue(),
    "Senior Backend Engineer",
  );
  await app.close();
  // The product workflows start from an older workspace with no new fields.
  const uuid = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const job = (n, name, company, status, extra = {}) => ({
    id: uuid(n),
    name,
    company,
    status,
    date: "2026-01-05",
    due: "",
    channel: "",
    notes: "",
    next: "",
    ...extra,
  });
  const resumeText =
    "Engineer, Northwind\n- Ran the payments API on Kubernetes\n- Wrote runbooks";
  fs.rmSync(previous, { force: true });
  fs.writeFileSync(
    file,
    JSON.stringify({
      config: { provider: "Claude Code", model: "" },
      real: {
        jobs: [
          job(1, "Backend Engineer", "Acme", "Saved", {
            reached: "Saved",
            channel: "https://jobs.example.com/acme/1?utm_source=x",
            notes: "Needs Kubernetes and Rust.",
          }),
          job(2, "Platform Engineer", "Globex", "Applied"),
          job(3, "Data Engineer", "Initech", "Saved", { reached: "Saved" }),
        ],
        people: [job(4, "Priya", "Acme, Inc.", "Draft")],
        history: [],
        resume: resumeText,
        profile: "Backend engineer who likes reliable systems and clear docs",
        target: "",
      },
    }),
  );
  await launch();
  const row = (n) => p.locator(`#rows [data-do="show:jobs:${uuid(n)}"] b`);
  const real = async () => (await stored()).real;
  const find = async (k, n) => (await real())[k].find((x) => x.id === uuid(n));
  // Counts stay counts while there are too few applications for a percentage.
  assert.match(await p.locator(".stat").nth(2).innerText(), /of 1 application/);
  assert.match(await p.locator(".aside").innerText(), /no next step/);
  await click("nav:Applications");
  await row(2).click();
  // Old records say what is known instead of inventing a history.
  assert.match(
    await p.locator(".timeline").innerText(),
    /Status changes are listed from now on/,
  );
  await p.locator("#log input").fill("Recruiter replied by email");
  await p.keyboard.press("Enter");
  await p.getByText("Added to the timeline").waitFor();
  await p.locator("#pane select.status").selectOption("Screening");
  const today = await p.evaluate(() =>
    import("./data.js").then((m) => m.day()),
  );
  assert.deepEqual((await find("jobs", 2)).log, [
    { at: today, note: "Recruiter replied by email" },
    { at: today, status: "Screening" },
  ]);
  await click("undo");
  assert.equal((await find("jobs", 2)).log.length, 1);
  await p.locator('#pane [data-next="next"]').fill("Call back");
  await p.locator('#pane [data-next="due"]').fill(today);
  await p.locator("#log input").focus();
  await p.getByText("Next step saved").waitFor();
  assert.equal((await find("jobs", 2)).next, "Call back");
  // The same posting with other tracking parameters is flagged while typing.
  await click("edit:jobs");
  await fill("channel", "https://www.jobs.example.com/acme/1/?ref=mail");
  await p.getByText("You may already have this").waitFor();
  await fill("name", "Backend Engineer");
  await fill("company", "Acme");
  await fill("pay", "$190,000");
  await fill("location", "Remote");
  // Opening Chrome keeps the new role even if nothing else is done.
  await app.evaluate(({ shell }) => {
    shell.openExternal = async () => {};
    const cp = process.getBuiltinModule("child_process");
    const spawn = cp.spawn;
    cp.spawn = (file, args, options) => {
      if (!/chrome\.exe$|^\/usr\/bin\/open$/.test(file))
        return spawn(file, args, options);
      const child = new cp.ChildProcess();
      process.nextTick(() => {
        child.emit("spawn");
        child.emit("close", 0);
      });
      return child;
    };
  });
  if (windows)
    await app.evaluate((_, root) => {
      process.env.LOCALAPPDATA = root;
    }, tmp);
  await click("simplify:jobs");
  await p.getByText("Did you submit to Acme?").waitFor();
  assert.equal((await real()).jobs[0].status, "Saved");
  assert.equal((await real()).jobs[0].pay, "$190,000");
  await p.keyboard.press("Escape");
  await click("filter:Duplicates");
  assert.equal(await p.locator("button.record").count(), 2);
  await click("filter:");
  await p.locator("#search").fill("190,000");
  assert.equal(await p.locator("button.record").count(), 1);
  await p.locator("#search").fill("");
  await click("nav:Overview");
  await p.locator('.today [data-do^="submitted:"]').click();
  await submit();
  const sent = (await real()).jobs[0];
  assert.equal(sent.status, "Applied");
  assert.equal(sent.next, "Follow up");
  assert.equal(sent.opened, "");
  assert.deepEqual(
    sent.log.map((e) => e.status),
    ["Saved", "Applied"],
  );
  // Dismissing a saved role is not an application, and moves to the next one.
  await click("stat:5");
  await row(1).click();
  await p.keyboard.press("x");
  await p.locator(".pane-head").getByText("Data Engineer").waitFor();
  await click("nav:Overview");
  assert.equal(await p.locator(".stat strong").first().innerText(), "2");
  // View, filter and sort survive a restart.
  await click("nav:Applications");
  assert.match(await p.locator("header p").innerText(), /^2 applied/);
  await click("filter:Applied");
  await click("sort:company");
  await app.close();
  await launch();
  await click("nav:Applications");
  assert.equal(
    await p.locator('[data-do="filter:Applied"]').getAttribute("aria-pressed"),
    "true",
  );
  await p.getByLabel("Sort by Company, now ascending").waitFor();
  await click("filter:");
  await click("view:Board");
  await p
    .locator(`[data-drag="jobs:${uuid(2)}"]`)
    .dragTo(p.locator('[data-drop="Interview"]'));
  await p.getByText("Globex moved to Interview").waitFor();
  assert.equal((await find("jobs", 2)).status, "Interview");
  await click("view:Table");
  // Role match links to the job, and quotes are checked against the resume.
  fs.writeFileSync(
    answer,
    `Good fit for the API work. Rust is the gap.

| Requirement | Evidence | Verdict |
| --- | --- | --- |
| Kubernetes | "Ran the payments API on Kubernetes" | Shown |
| Rust | None | Not shown |
| Scale | "Served a billion users" | Partial |`,
  );
  await row(1).click();
  await click("compare:" + uuid(1));
  await p.locator("#run .primary").click();
  await p.locator(".verified").waitFor();
  assert.equal(await p.locator(".verified").count(), 1);
  assert.equal(await p.locator(".unverified").count(), 1);
  await click("nav:Applications");
  await row(1).click();
  await p.getByText("1 shown, 1 partly shown, 1 not shown").waitFor();
  await p.locator("#pane").getByText("AI assessment").waitFor();
  // A LinkedIn rewrite reaches the saved profile text.
  fs.writeFileSync(
    answer,
    `Solid start.

| Original | Rewrite | Reason | Necessity |
| --- | --- | --- | --- |
| Backend engineer who likes reliable systems | Backend engineer who builds reliable payment systems | Says what you build | 9 |`,
  );
  await click("nav:AI tools");
  await click("agent:1");
  await p.locator("#run .primary").click();
  await click("accept:2.0");
  await p.getByText("LinkedIn text updated").waitFor();
  assert.equal(
    (await real()).profile,
    "Backend engineer who builds reliable payment systems and clear docs",
  );
  // An AI draft lands on the contact, and sending it is recorded by hand.
  fs.writeFileSync(answer, "Hi Priya, could we talk about the backend role?");
  await click("nav:Outreach");
  await p.locator("button.record b").click();
  await p.locator("#pane").getByText("Also at").waitFor();
  await p.locator('#pane [data-do^="edit:"]').click();
  await p.locator("dialog [name=job]").selectOption(uuid(1));
  await submit();
  await click("write:" + uuid(4));
  assert.equal(await p.locator("#run select").inputValue(), uuid(1));
  await p.locator("#run .primary").click();
  await click("log:2");
  await p.getByText("Saved as a draft").waitFor();
  assert.match(await p.locator("[data-message]").inputValue(), /Hi Priya/);
  await click("nav:History");
  await p.getByText("Send your message to Priya").click();
  await click("mark-sent:" + uuid(4));
  await submit();
  const priya = await find("people", 4);
  assert.equal(priya.status, "Sent");
  assert.equal(priya.draft, "");
  assert.match(priya.log.at(-1).note, /Hi Priya/);
  assert.ok(priya.due > today);
  await p.getByText("No reply for 0 days").waitFor();
  await p.locator("#pane").getByText("Draft message").count();
  assert.equal(await p.locator('#pane [data-do^="session:"]').count(), 1);
  // Everything above survives a backup, and bad new fields are refused.
  const check = (v) =>
    p.evaluate(
      (v) =>
        import("./backup.js").then(({ validateBackup }) => {
          try {
            validateBackup(v);
            return true;
          } catch {
            return false;
          }
        }),
      v,
    );
  const whole = { config: { provider: "", model: "" }, real: await real() };
  assert.equal(await check(whole), true);
  for (const damage of [
    (v) => (v.real.jobs[0].log[0].at = "yesterday"),
    (v) => (v.real.jobs[0].log[0].extra = "x"),
    (v) => (v.real.people[0].job = "nobody"),
    (v) => (v.real.jobs[0].draft = "not for jobs"),
    (v) => (v.real.history[0].decisions = { "2.0": "maybe" }),
  ]) {
    const broken = structuredClone(whole);
    damage(broken);
    assert.equal(await check(broken), false, String(damage));
  }
  // Deleting a role clears the contact's link, and undo brings both back.
  await click("nav:Applications");
  await row(1).click();
  await p.locator('#pane [data-do^="edit:"]').click();
  await click("delete:jobs:" + uuid(1));
  await submit();
  assert.equal((await find("people", 4)).job, "");
  await click("undo");
  assert.equal((await find("people", 4)).job, uuid(1));
  // A session can be stopped from the activity list.
  await click("nav:AI tools");
  await click("agent:3");
  await fill("input", "SLOW_TEST");
  await p.locator("#run .primary").click();
  await click("nav:History");
  await p.locator('[data-do^="stop:"]').click();
  await p.locator("#rows").getByText("Stopped").waitFor();
  await click("filter:Stopped");
  assert.equal(await p.locator('#rows [data-do^="session:"]').count(), 1);
  assert.equal(await p.locator('[data-do^="retry:"]').count(), 1);
  // Several roles are compared one at a time, without leaving the page.
  const match =
    "Good fit.\n\n| Requirement | Evidence | Verdict |\n| --- | --- | --- |\n| Go | None | Not shown |";
  fs.writeFileSync(answer, match);
  await click("nav:Applications");
  for (const n of [2, 3]) {
    await row(n).click();
    await p.locator('#pane [data-do^="edit:"]').click();
    await fill("notes", n === 2 ? "Needs Go. SLOW_TEST" : "Needs Go.");
    await submit();
  }
  await p.locator('[data-pick="all"]').click();
  await click("compareAll");
  await p.locator("dialog").getByText("no job description").waitFor();
  const asked = requests().length;
  await submit();
  await p.getByText(/Comparing \d roles/).waitFor();
  assert.ok(await p.locator("#rows .record").first().isVisible());
  await click("nav:History");
  await p.locator('[data-do="filter:Queued"]').waitFor();
  assert.equal(
    await p.locator('[data-do="filter:In progress"] span').innerText(),
    "1",
  );
  // Stopping one lets the others continue. Order in the queue can vary.
  for (let i = 0; i < 40; i++) {
    const slow = p
      .locator("#rows .task", { hasText: "Globex" })
      .first()
      .locator('[data-do^="stop:"]');
    if (!(await slow.count())) break;
    await slow.click();
    await p.waitForTimeout(250);
  }
  await p.getByText(/role match(es are| is) ready/).waitFor();
  assert.ok(requests().length > asked);
  assert.equal(await p.locator('[data-do="filter:Queued"]').count(), 0);
  // A plan's limit pauses the queue. It is still there after a restart.
  await click("config");
  await pick("Gemini", "gemini-test");
  await click("nav:Applications");
  await p.locator('[data-pick="all"]').click();
  await click("compareAll");
  await submit();
  await p.getByText(/rest wait for your plan/).waitFor();
  await click("nav:History");
  {
    const paused = () => p.locator(".notice", { hasText: "waiting" });
    const text = await paused().innerText();
    assert.match(text, /\d role match(es)? waiting\. Quota reached/);
    const held = async () => (await stored()).prefs.waiting.ids.length;
    const wait = await held();
    assert.equal(
      await p.locator("#rows em", { hasText: "Paused" }).count(),
      wait,
    );
    await p.screenshot({ path: path.join(tmp, "paused.png") });
    await app.close();
    await launch();
    await click("nav:History");
    assert.equal(await paused().innerText(), text);
    const before = requests().length;
    // Continuing tries one, and waits again instead of trying them all.
    await click("queue-go");
    await p.getByText(/rest wait for your plan/).waitFor();
    assert.equal(requests().length, before + 1);
    assert.equal(await held(), wait);
    await click("queue-clear");
    assert.equal(await paused().count(), 0);
    assert.equal(await held(), 0);
  }
  // Any other failure stops the rest.
  await click("config");
  await pick("Claude Code", "claude-sonnet-5-6");
  await click("nav:Applications");
  for (const n of [2, 3]) {
    await row(n).click();
    await p.locator('#pane [data-do^="edit:"]').click();
    await fill("notes", "Needs Go. FAIL_TEST");
    await submit();
  }
  await p.locator('[data-pick="all"]').click();
  await click("compareAll");
  await submit();
  await p.getByText(/rest need attention/).waitFor();
  await click("nav:History");
  assert.ok(
    (await p.getByText("Not started, because the session before").count()) > 0,
  );
  // Due steps are announced once a day, only behind other windows, by count.
  await app.evaluate(({ ipcMain }) => {
    globalThis.notes = [];
    ipcMain.removeHandler("notify");
    ipcMain.handle("notify", (_, text) => !!notes.push(text));
  });
  await p.addInitScript(() => {
    const every = window.setInterval;
    window.setInterval = (run, ms) =>
      ms === 60000 ? (window.minute = run) : every(run, ms);
    window.focused = true;
    document.hasFocus = () => window.focused;
    Date.prototype.getHours = () => 10;
  });
  await p.reload();
  await p.waitForSelector("nav .active");
  const minute = () => p.evaluate(() => window.minute());
  await minute();
  await p.evaluate(() => (window.focused = false));
  await minute();
  await minute();
  const notes = await app.evaluate(() => globalThis.notes);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /^\d+ next steps? (is|are) due$/);
  // Rules that are easier to check directly.
  const rules = await p.evaluate(async () => {
    const m = await import("./records.js");
    const job = (id, channel, name = "Engineer", company = "Acme") => ({
      id,
      channel,
      name,
      company,
    });
    const pair = (a, b) => m.duplicates([a, b]).size;
    return {
      diff: m.diff("built the old api", "built the new api fast"),
      postings: pair(job(1, "https://a.com/1"), job(2, "https://a.com/2")),
      sites: pair(job(1, "https://a.com/1"), job(2, "https://b.com/9")),
      ids: pair(
        job(1, "https://a.com/j?gh_jid=1", "A"),
        job(2, "https://a.com/j?gh_jid=2", "B"),
      ),
      passages: [
        m.findPassage("I like Go. I like Go. I build APIs", "I like Go", false),
        m.findPassage("I like Go. I build APIs", "I build APIs", false)?.start,
        m.findPassage("- I build APIs for banks", "I build APIs", true),
      ],
      plain: m.suggestions({
        index: 0,
        messages: [
          { role: "assistant", content: "| a | b |\n|---|---|\n| 1 | 2 |" },
        ],
      }).length,
    };
  });
  assert.deepEqual(rules, {
    diff: [
      ["", "built the"],
      ["del", "old"],
      ["ins", "new"],
      ["", "api"],
      ["ins", "fast"],
    ],
    postings: 0,
    sites: 2,
    ids: 0,
    passages: [null, 11, null],
    plain: 0,
  });
  await progress();
  await click("nav:Applications");
  await row(2).click();
  // A narrow window keeps every page inside its width.
  await p.setViewportSize({ width: 400, height: 700 });
  assert.equal(await p.locator("#rows").isVisible(), false);
  assert.ok(await p.locator(".pane-head").isVisible());
  await click("close-pane");
  for (const name of ["Overview", "Applications", "AI tools", "Profile"]) {
    await click("nav:" + name);
    assert.ok(
      await p
        .locator("main")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
      name + " scrolls sideways",
    );
  }
  assert.deepEqual(errors, []);
  console.log("Smoke tests passed");
} finally {
  await app?.close();
}
