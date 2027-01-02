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
// A saved screenshot is not encrypted, so the app has to remove it.
const folder = fs.mkdtempSync(
  path.join(os.tmpdir(), "claude-chrome-screenshots-"),
);
const saved = path.join(folder, "screenshot-1.jpg");
const pixel =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
fs.writeFileSync(world, JSON.stringify({ link: "missing", pixel, saved }));
fs.writeFileSync(
  path.join(bin, "fake.cjs"),
  `const fs=require("fs");const args=process.argv.slice(2),a=args.join(" ");
const file=${JSON.stringify(world)},w=JSON.parse(fs.readFileSync(file,"utf8"));
const put=(v)=>fs.writeFileSync(file,JSON.stringify({...w,...v}));
const say=(v)=>console.log(typeof v==="string"?v:JSON.stringify(v));
const note=(v)=>fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(v)+"\\n");
if(a==="auth status")say({loggedIn:true});
else if(a==="app-server"||(a.includes("--input-format")&&!a.includes("--chrome"))){
// What is left of a plan, in the words of Claude Code and Codex.
const soon=Math.floor(Date.now()/1000)+3600,used=w.used??43;
process.stdin.setEncoding("utf8").on("data",(d)=>{for(const line of d.trim().split("\\n")){const m=JSON.parse(line);
if(m.request?.subtype==="get_usage"){
say({type:"control_response",response:{subtype:"success",request_id:m.request_id,response:{rate_limits:w.key?null:{limits:[
{kind:"session",percent:used,resets_at:new Date(soon*1000).toISOString()},{kind:"weekly_all",percent:28,resets_at:null},
{kind:"weekly_scoped",percent:95,resets_at:null,scope:{model:{display_name:"Fable"}}}]}}}})}
if(m.id===1)say({id:1,result:{}});
if(m.id===2)say({id:2,result:{accountId:"private",rateLimits:{primary:{usedPercent:4,windowDurationMins:300,resetsAt:soon},secondary:{usedPercent:7,windowDurationMins:10080,resetsAt:soon}}}})}})}
else if(a==="mcp get simplify"){if(w.link==="missing"){console.error("No MCP server found");process.exit(1)}
say("simplify:\\n  Status: "+(w.link==="connected"?"✔ Connected":"! Needs authentication")+"\\n  URL: https://mcp.simplify.jobs/mcp")}
else if(a.startsWith("mcp add")){note({add:args});put({link:"signin"})}
else if(a.startsWith("mcp login")){
// The real one refuses to sign in without a terminal.
if(!process.stdin.isTTY){note({refused:args});process.exit(1)}
note({login:args,browser:process.env.BROWSER});put({link:"connected"});setTimeout(()=>{},60000)}
else if(a.includes("--chrome")){
// Works in Chrome: one process per step, and more messages can follow.
let rest="",n=0;process.stdin.setEncoding("utf8").on("data",(d)=>{const all=(rest+d).split("\\n");rest=all.pop();
for(const line of all){const text=JSON.parse(line).message.content,w=JSON.parse(fs.readFileSync(file,"utf8"));
note({chrome:args,input:text});
// Like the real one, totals grow over the whole process.
const reply=(v)=>{n++;if(v==="limit"){say({type:"rate_limit_event",rate_limit_info:{status:"rejected",resetsAt:Math.floor(Date.now()/1000)+3600}});
return say({type:"result",is_error:true,result:"You have hit your session limit"})}
say({type:"result",is_error:false,result:JSON.stringify(v),modelUsage:{m:{inputTokens:900*n,cacheReadInputTokens:90*n,outputTokens:10*n,costUSD:n}}})};
// Finds Chrome first. The real one can have it on several computers.
const tool=(id,name,input,content)=>{say({type:"assistant",message:{content:[{type:"tool_use",id,name:"mcp__claude-in-chrome__"+name,input}]}});
if(content)say({type:"user",message:{content:[{type:"tool_result",tool_use_id:id,content}]}})};
const words=(text)=>({type:"text",text}),
see=(data)=>({type:"image",source:{type:"base64",media_type:"image/png",data}});
if(!n){const all=w.browsers??[{deviceId:"here",name:"Browser 1",osPlatform:"Windows",isLocal:true}];
tool("b1","list_connected_browsers",{},[words(JSON.stringify(all)),words("Tab Context:")]);
if(!w.skips)tool("b2","select_browser",{deviceId:all[0].deviceId},[words("Selected")])}
if(text.includes('"url"'))say({type:"assistant",message:{content:[{type:"tool_use",name:"mcp__claude-in-chrome__navigate",input:{url:"https://jobs.example.com/x"}}]}});
say({type:"assistant",message:{content:[{type:"tool_use",name:"mcp__claude-in-chrome__form_input",input:{}}]}});
if(w.saved)fs.writeFileSync(w.saved,"x");
tool("s1","computer",{action:"scroll"},[see(w.pixel)]);
tool("s2","computer",{action:"screenshot"},[words("Done"),see(w.pixel),words("Screenshot saved to: "+(w.saved||"nowhere"))]);
if(/approved submitting/.test(text)){tool("s3","computer",{action:"left_click"},[words("Clicked")]);tool("s4","computer",{action:"screenshot"},[see(w.pixel)])}
if(/approved submitting/.test(text)){if(w.send==="crash")process.exit(1);reply(w.send)}
else if(/finished that step/.test(text))reply(w.form);
else{const v=JSON.parse(text);v.url?reply(w.form):reply(v.company==="Hooli"?{url:""}:{url:"https://jobs.example.com/"+v.company,description:"Run our platform",limits:["No visa sponsorship"]})}}})}
else if(fs.existsSync("simplify.json")){const input=fs.readFileSync(0,"utf8");
const config=JSON.parse(fs.readFileSync("simplify.json","utf8"));
note({tools:args[args.indexOf("--allowedTools")+1],args:a,input,url:config.mcpServers.simplify.url});
say({type:"system",subtype:"init",mcp_servers:[{name:"simplify",status:"connected"}]});
const use=(name,input,out)=>{say({type:"assistant",message:{content:[{type:"tool_use",id:name,name:"mcp__simplify__"+name,input}]}});
if(out!==undefined)say({type:"user",message:{content:[{type:"tool_result",tool_use_id:name,content:[{type:"text",text:out}]}]}})};
const end=(v)=>say({type:"result",subtype:"success",is_error:false,result:"Here it is:\\n\`\`\`json\\n"+JSON.stringify(v)+"\\n\`\`\`"});
if(input.startsWith("Call get_profile")){use("get_profile",{},JSON.stringify(w.profile));use("get_preferences",{},JSON.stringify(w.preferences));end({})}
else if(input.startsWith("Call get_job")){use("get_job",{},JSON.stringify({description:"<p>Keep the platform up.</p><ul><li>Go</li></ul>"}));end({})}
else if(input.includes("search_jobs")){use("search_jobs",{},"jobs");end(input.includes("job title")?w.aimed:w.matches)}
else if(input.includes("Job Tracker"))end(w.tracker);
else process.exit(1)}
else if(a.startsWith("-p")&&w.answers){const input=fs.readFileSync(0,"utf8");note({answers:input});
say({type:"result",is_error:false,result:"Here: "+JSON.stringify({answers:JSON.parse(input).questions.map((x)=>({id:x.id,...w.answers[x.question]}))})})}
else if(a.startsWith("-p")){fs.readFileSync(0);say({type:"result",is_error:false,result:w.review})}`,
);
const windows = process.platform === "win32";
const fake = `"${process.execPath}" "${path.join(bin, "fake.cjs")}"`;
for (const name of ["claude", "codex"])
  fs.writeFileSync(
    path.join(bin, name + (windows ? ".cmd" : "")),
    windows ? `@${fake} %*\r\n` : `#!/bin/sh\nexec ${fake} "$@"\n`,
    { mode: 0o755 },
  );
const calls = () =>
  fs.existsSync(log)
    ? fs.readFileSync(log, "utf8").trim().split("\n").map(JSON.parse)
    : [];

const errors = [];
let app, p, ask;
const launch = async () => {
  app = await _electron.launch({
    args: [".", "--user-data-dir=" + tmp, "--use-mock-keychain"],
    env: {
      ...process.env,
      USERPROFILE: tmp,
      HOME: tmp,
      RAY_TEST_PLANS: "1",
      PATH: bin + path.delimiter + process.env.PATH,
    },
  });
  p = await app.firstWindow();
  ask = p.locator("dialog");
  p.setDefaultTimeout(15000);
  await p.setViewportSize({ width: 1340, height: 880 });
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (["error", "warning"].includes(m.type())) errors.push(m.text());
  });
  await p.waitForSelector("nav .active");
  // Links are recorded instead of opened.
  await app.evaluate(({ shell }) => {
    globalThis.chromeTabs = [];
    const child = process.getBuiltinModule("node:child_process"),
      { spawn } = child;
    child.spawn = (file, args, options) => {
      if (!/chrome\.exe$|^\/usr\/bin\/open$/.test(file))
        return spawn(file, args, options);
      chromeTabs.push(args.at(-1));
      return spawn(process.execPath, ["-e", "0"], {
        ...options,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      });
    };
    globalThis.opened = [];
    // What this computer has installed must not change the result.
    globalThis.ready = {
      ...{ claude: true, chrome: true, helper: true, simplify: true },
    };
    const { ipcMain } = process
      .getBuiltinModule("node:module")
      .createRequire(process.cwd() + "/")("electron");
    ipcMain.removeHandler("assistReady");
    ipcMain.handle("assistReady", () => ready);
    shell.openExternal = async (url) => opened.push(url);
  });
};
const click = (s) => p.locator(`[data-do="${s}"]`).first().click();
const jobs = () =>
  p.evaluate(() => api.load().then((v) => v.current.real.jobs));
const shot = (name) => p.screenshot({ path: path.join(tmp, name + ".png") });
const row = (text) => p.locator(".job", { hasText: text }).first();
const link = (n) => "https://simplify.jobs/p/" + n + "?utm_source=claude";
const tabs = () => app.evaluate(() => chromeTabs);
try {
  await launch();
  await click("config");
  await p.locator('[name=provider][value="Claude Code"]').check();
  await p.locator("dialog .primary").click();

  // Connecting adds the official server once, signs in through Chrome, brings in
  // the person's details and then jobs.
  set({
    profile: {
      ...{ first_name: "Ray", last_name: "Test", email: "ray@example.com" },
      ...{ location: "Austin, TX, USA", address: null, phone: "+15125550100" },
      ...{ work_auth_us: true, sponsorship: false },
      linkedin: "https://www.linkedin.com/in/ray-test/",
      experience: [
        {
          ...{ title: "Backend Engineer", company: { name: "Northwind" } },
          ...{ start_month: 3, start_year: 2021, currently_working: true },
          description: "● Led a migration\n● Cut costs",
        },
      ],
      education: [
        {
          ...{ degree: "BACHELOR", major: { name: "Computer Science" } },
          education: { name: "State University" },
        },
      ],
      skill: [{ skill: { name: "Go" } }],
    },
    preferences: {
      prefers_experience_levels: ["SENIOR"],
      function: [
        { title: "Software Engineering", parent_function_id: null },
        { title: "Backend Engineering", parent_function_id: "x" },
      ],
      region: [{ name: "Remote in USA" }],
    },
  });
  set({
    matches: [
      ["j1", "Platform Engineer", "Globex"],
      ["j2", "Backend Engineer", "Initech"],
      ["j3", "Site Reliability Engineer", "Umbrella"],
      ["j4", "Data Engineer", "Hooli"],
      ["j5", "Go Engineer", "Stark"],
      ["j6", "Web Engineer", "Wonka"],
      ["j7", "API Engineer", "Aperture"],
    ].map(([id, title, company], n) => ({
      ...{ id, title, company, location: "Remote", pay: "$150k" },
      ...{ url: link(n), posted: "Dec 30", why: "Fits your stack" },
    })),
  });
  await click("nav:Apply");
  await p.getByRole("heading", { name: "Next: connect Simplify" }).waitFor();
  assert.equal(calls().length, 0);
  await shot("connect");
  await click("hub-connect");
  await row("Globex").waitFor();
  assert.equal(
    calls()[0].add.join(" "),
    "mcp add --transport http simplify https://mcp.simplify.jobs/mcp --scope user",
  );
  const login = calls().find((c) => c.login);
  // Simplify's extension is in Chrome, so sign-in has to open there.
  if (login.browser !== undefined) assert.match(login.browser, /chrome/i);
  const mine = await p.evaluate(() => api.load().then((v) => v.current.real));
  assert.equal(mine.target, "Senior Backend Engineer");
  assert.match(
    mine.resume,
    /^Ray Test\nAustin, TX, USA \| ray@example\.com[^]*Backend Engineer, Northwind, Mar 2021 to present\n- Led a migration\n- Cut costs[^]*Bachelor, Computer Science, State University[^]*Go$/,
  );
  assert.equal(mine.standing.legalName, "Ray Test");
  assert.equal(mine.standing.authorized, "Yes");
  assert.equal(mine.standing.sponsor, "No");
  // Simplify does not know the street, and nothing is agreed to for anyone.
  assert.ok(!mine.standing.address && !mine.standing.privacy);
  assert.ok(!calls().some((c) => c.refused));
  const search = calls().at(-1);
  // Reading can never submit, and no other connector or tool is available.
  // Only free tools that read. Nothing can submit, spend credits or edit.
  assert.deepEqual(
    search.tools
      .split(",")
      .filter((name) => /\*|apply|credit|edit|save/.test(name)),
    [],
  );
  assert.match(search.tools, /mcp__simplify__search_jobs/);
  assert.match(search.args, /--tools {2}--restricted .*--strict-mcp-config/);
  assert.equal(search.url, "https://mcp.simplify.jobs/mcp");
  // Nothing is ticked for anyone.
  assert.equal(await p.locator("[data-job]:checked").count(), 0);
  assert.equal((await jobs()).length, 0);
  await shot("matches");

  // Nothing is asked first. What is missing is asked once, at the final check.
  const missing = (question, more = {}) => ({
    ...{ question, options: [], required: true, long: false },
    ...more,
  });
  const ready = {
    status: "ready",
    fields: [
      { question: "First name", value: "Ray", source: "Simplify" },
      { question: "Proudest project?", value: "I moved it.", source: "Draft" },
    ],
    missing: [
      missing("Clearance?", { options: ["Yes", "No"] }),
      missing("I accept the privacy policy", {
        ...{ about: "privacy", options: ["I accept"] },
      }),
      missing("Working hours?", { required: false }),
      missing("Best result?", { required: false, long: true }),
      missing("Level?", { required: false, options: ["Senior", "Staff"] }),
      missing("Gender", { required: false }),
      missing("Answer without using AI: why us?", { required: false }),
    ],
    agreed: ["Interview rules"],
  };
  set({ form: ready, send: { submitted: true, confirmation: "Thank you" } });
  await p.locator('[data-job="all"]').check();
  await click("hub-apply");
  await ask.getByText("Apply to 5 jobs?").waitFor();
  assert.match(await ask.innerText(), /The other 2 stay in the list/);
  await shot("confirm");
  await ask.locator(".primary").click();
  await ask.getByText("Send this to Globex?").waitFor();
  const chrome = () => calls().filter((c) => c.chrome);
  // The description tells two jobs with the same title apart.
  assert.match(chrome()[0].input, /Keep the platform up/);
  // The step that searches the web gets nothing personal.
  assert.match(chrome()[0].chrome.join(" "), /--tools WebSearch/);
  assert.doesNotMatch(chrome()[0].input, /standing|resume|stories/);
  assert.doesNotMatch(chrome()[1].chrome.join(" "), /WebSearch/);
  assert.match(chrome()[1].input, /authorized to work/);
  // It can tell this computer's Chrome from one on another computer.
  for (const c of chrome().slice(0, 2))
    assert.match(
      c.chrome.join(" "),
      /list_connected_browsers,mcp__claude-in-chrome__select_browser/,
    );
  const text = await ask.innerText();
  assert.match(text, /No visa sponsorship/);
  assert.match(text, /Interview rules/);
  // The form as it is in Chrome, without the same view twice.
  assert.equal(await ask.locator(".shots img").count(), 1);
  assert.ok(
    await ask
      .locator(".shots img")
      .evaluate((img) => img.decode().then(() => img.naturalWidth === 1)),
  );
  // A long dialog must not squeeze out the form or what was agreed to.
  for (const part of [".shots", ".names"])
    assert.ok(
      await ask
        .locator(part)
        .evaluate(
          (el) =>
            el.clientHeight > 12 &&
            el.clientHeight >= Math.min(el.scrollHeight, 220),
        ),
      part,
    );
  assert.ok(!fs.existsSync(saved));
  // The page behind it names the Chrome in use and shows the newest picture.
  assert.match(
    await p.locator("#assist-where").innerText(),
    /Browser 1 \(Windows\)/,
  );
  assert.ok(await p.locator("#assist-shot").isVisible());
  await shot("review");
  // A wrong name can be changed right here. The form is then filled in again
  // with it, and nothing is sent.
  const fills = chrome().length;
  await ask.getByText(/^All answers/).click();
  await ask.getByText("Change my details").click();
  await ask.locator("[name=preferredName]").fill("Ray Tester");
  await ask.locator(".primary").click();
  await p.getByText("Fill it in again").click();
  await ask.getByText("Send this to Globex?").waitFor();
  assert.equal(chrome().length, fills + 1);
  assert.match(
    chrome().at(-1).input,
    /"Name to use on applications","answer":"Ray Tester"/,
  );
  // AI can answer what is missing. It gets the notes, leaves what it does not
  // know to the person, and never sees personal or no-AI questions.
  const reply = (answer, basis, guess = false) => ({ answer, basis, guess });
  set({
    answers: {
      "Clearance?": reply("", "Do you hold a clearance?"),
      "Working hours?": reply("9 to 5 Pacific <b>", "Your notes"),
      "Best result?": reply("I cut it by [how much?]", "Resume"),
      "Level?": reply("senior", "Current title", true),
    },
  });
  assert.equal(await ask.locator('[data-do^="assist-answer:"]').count(), 5);
  for (const name of ["m1", "m5", "m6", "f0"])
    assert.equal(
      await ask.locator(`[data-do="assist-answer:${name}"]`).count(),
      0,
      name,
    );
  await ask.locator("[name=notes]").fill("Pacific time");
  await click("assist-answers");
  await ask.getByText("3 answers filled in").waitFor();
  const asked = JSON.parse(calls().findLast((c) => c.answers).answers);
  assert.equal(asked.notes, "Pacific time");
  assert.equal(asked.job.company, "Globex");
  assert.deepEqual(
    asked.questions.map((x) => x.question),
    ["Clearance?", "Working hours?", "Best result?", "Level?"],
  );
  const why = (name) => ask.locator("#why-" + name).innerText();
  assert.equal(
    await ask.locator("[name=m2]").inputValue(),
    "9 to 5 Pacific <b>",
  );
  assert.equal(await ask.locator("[name=m4]").inputValue(), "Senior");
  assert.equal(await ask.locator("[name=m0]").inputValue(), "");
  assert.match(await why("m0"), /^Needs you\. Do you hold/);
  assert.match(await why("m4"), /^A guess, so check it/);
  await shot("answers");
  // Closing keeps it all. One question can be asked again, with what is there.
  await click("close");
  await click("assist-review");
  assert.equal(await ask.locator("[name=notes]").inputValue(), "Pacific time");
  assert.equal(await ask.locator("[name=m4]").inputValue(), "Senior");
  set({ answers: { "Proudest project?": reply("I moved it well.", "Story") } });
  await ask.locator('[data-do="assist-answer:f1"]').click();
  await ask.getByText("1 answer filled in").waitFor();
  assert.equal(await ask.locator("[name=f1]").inputValue(), "I moved it well.");
  assert.equal(
    JSON.parse(calls().findLast((c) => c.answers).answers).questions[0].soFar,
    "I moved it.",
  );
  set({ answers: undefined });
  // A gap it left may not reach the employer.
  await ask.locator("[name=m0]").selectOption("No");
  await ask.locator("[name=m1]").check();
  await ask.locator(".primary").click();
  await p.getByText("in [brackets] before sending").waitFor();
  assert.ok(!calls().some((c) => /approved submitting/.test(c.input ?? "")));
  for (const name of ["m2", "m3"]) await ask.locator(`[name=${name}]`).fill("");
  for (const name of ["m0", "m4"])
    await ask.locator(`[name=${name}]`).selectOption("");
  await ask.locator("[name=m1]").uncheck();
  // A missing answer has to be given before anything can be sent.
  await ask.locator(".primary").click();
  assert.ok(!calls().some((c) => /approved submitting/.test(c.input ?? "")));
  await ask.locator("[name=m0]").selectOption("No");
  await ask.locator("[name=m1]").check();
  await ask.locator("[name=f1]").fill("I moved 14 services.");
  await ask.locator(".primary").click();
  let all = await jobs();
  const at = (name) => all.find((x) => x.company === name);
  // The next one starts by itself, and remembers the answer.
  await ask.getByText("Send this to Initech?").waitFor();
  const sends = () =>
    calls().filter((c) => /approved submitting/.test(c.input ?? ""));
  assert.equal(sends().length, 1);
  assert.match(sends()[0].input, /"Clearance\?","answer":"No"/);
  assert.match(sends()[0].input, /I moved 14 services/);
  assert.match(chrome().at(-1).input, /"Clearance\?","answer":"No"/);
  // The privacy policy was accepted once, for every later application.
  assert.match(chrome().at(-1).input, /privacy policies[^}]*Always accept/);
  all = await jobs();
  assert.equal(at("Globex").status, "Applied");
  assert.match(JSON.stringify(at("Globex").log), /Thank you.*Interview rules/);
  assert.match(at("Globex").notes, /Keep the platform up/);
  assert.match(at("Globex").channel, /jobs\.example\.com/);

  // Everything that was sent is kept with the role, as it was finally written.
  const { sent, due, next } = at("Globex");
  assert.equal(sent.confirmed, true);
  assert.deepEqual(
    sent.answers.map((a) => [a.question, a.answer, a.source]),
    [
      ["First name", "Ray", "Simplify"],
      ["Proudest project?", "I moved 14 services.", "Draft, edited by you"],
      ["Clearance?", "No", "You"],
      ["I accept the privacy policy", "I accept", "You"],
    ],
  );
  assert.deepEqual(sent.agreed, ["Interview rules"]);
  assert.ok(sent.steps.includes("Opened jobs.example.com"));
  assert.ok(sent.steps.includes("Filling in the form"));
  assert.ok(sent.steps.includes("Used Chrome: Browser 1 (Windows)"));
  // The form right before Submit and the page after it, encrypted.
  assert.equal(sent.shots, 2);
  const shots = path.join(tmp, "screenshots", at("Globex").id + ".rjp");
  assert.ok(!fs.readFileSync(shots).includes("base64"));
  // The follow-up is the same as after confirming one by hand.
  assert.equal(next, "Follow up");
  assert.ok(due > at("Globex").date);

  const second = async () => {
    await ask.locator("[name=m0]").selectOption("No");
    if (await ask.locator("[name=m1]").count())
      await ask.locator("[name=m1]").check();
  };
  // The form can still need something. That was not sent, so it can go again.
  set({ send: { submitted: false, missing: [missing("ZIP code?")] } });
  await second();
  await ask.locator(".primary").click();
  await p.getByText("needs something else before").waitFor();
  await click("assist-review");
  set({ send: "crash" });
  await ask.locator("[name=m0]").fill("94105");
  await ask.locator(".primary").click();
  // When it is unclear, it says so and never sends it again by itself.
  await p.getByText("It may have been sent").waitFor();
  assert.equal(sends().length, 3);
  await shot("unsure");
  set({ send: { submitted: true }, form: { status: "signin" } });
  await click("assist-open");
  await p.getByText("Did you submit to Initech?").waitFor();
  await p.getByText("Not yet", { exact: true }).click();

  // Without Chrome here it says what to do, and tries the same job again.
  await p.getByText("needs you to sign in").waitFor();
  set({ form: { status: "nochrome" } });
  await click("assist-resume");
  await p.getByText("cannot reach Chrome on this computer").waitFor();
  assert.equal(await p.locator(".steps li").count(), 3);
  await shot("nochrome");
  // Claude is told to use this computer's Chrome, and stopped if it does not.
  const sends1 = chrome().length;
  const there = {
    ...{ deviceId: "pc", name: "Browser 2", osPlatform: "Windows" },
    isLocal: false,
  };
  set({ form: ready, browsers: [there] });
  await click("assist-again");
  await p.getByText("another computer, Browser 2 (Windows)").waitFor();
  assert.equal(await p.locator(".steps li").count(), 3);
  assert.equal(chrome().length, sends1 + 1);
  await shot("elsewhere");
  // Also when it goes ahead without choosing, or both use the same system.
  set({ skips: true });
  await click("assist-again");
  await p.getByText("another computer, Browser 2 (Windows)").waitFor();
  const here = { deviceId: "here", name: "Browser 1", onThisComputer: true };
  set({ skips: false, browsers: [{ ...there, isLocal: true }, here] });
  await click("assist-again");
  await p.getByText("another computer, Browser 2 (Windows)").waitFor();
  set({ skips: true });
  await click("assist-again");
  await p.getByText("could not tell which Chrome").waitFor();
  set({ skips: false, browsers: [here, there] });
  set({ form: { status: "signin" } });
  await click("assist-again");

  // The person signs in, and Claude carries on in the same tab.
  await p.getByText("needs you to sign in").waitFor();
  set({ form: { ...ready, missing: [] } });
  await click("assist-resume");
  await ask.getByText("Send this to Umbrella?").waitFor();
  await ask.getByText("Finish it myself in Chrome").click();
  // A job that is not on the employer's site opens for the person instead.
  await p.getByText("could not find this job").waitFor();
  assert.deepEqual(await tabs(), []);
  await click("assist-open");
  await p.getByText("Did you submit to Hooli?").waitFor();
  assert.deepEqual(await tabs(), [link(3)]);
  // It does not interrupt an open question, so open this one from the page.
  await p.getByText("Stark is ready to check").waitFor();
  await p.getByText("Not yet", { exact: true }).click();
  // A pointer on that message keeps it up. It must still make way for the news.
  await p.getByText("Stark is ready to check").hover();
  await p.evaluate(() =>
    document.querySelector('[data-do="assist-review"]').click(),
  );
  await ask.getByText("Send this to Stark?").waitFor();
  await ask.locator(".primary").click();
  await p.getByText("Applied to Stark").waitFor();
  assert.equal(await p.locator(".assist").count(), 0);
  all = await jobs();
  for (const name of ["Initech", "Umbrella", "Hooli"])
    assert.ok(at(name).status === "Saved" && at(name).opened, name);
  await row("Wonka").waitFor();
  await shot("progress");

  // Missing extensions are the only thing that can stop an application.
  await app.evaluate(() => (ready.helper = false));
  await row("Aperture").getByText("Apply", { exact: true }).click();
  await p.getByText("One thing before the first application").waitFor();
  assert.match(await p.locator(".needs").innerText(), /Claude in Chrome/);
  assert.equal(await p.locator(".needs button").count(), 1);
  await shot("needs");
  await p.keyboard.press("Escape");
  await app.evaluate(() => (ready.helper = true));

  // At the plan's limit nothing is lost, also not when the app closes.
  const notSent = sends().length;
  set({ form: "limit", send: { submitted: true } });
  await p.locator('[data-job="all"]').check();
  await click("hub-apply");
  await ask.locator(".primary").click();
  await p.getByText("2 applications are waiting").waitFor();
  assert.match(
    await p.locator(".assist").innerText(),
    /session limit.*Try again after .*\d/,
  );
  await shot("limit");
  await app.close();
  await launch();
  await p.getByText("2 applications are waiting to be filled in").waitFor();
  await shot("limit-overview");
  // Nothing starts by itself.
  const quietly = chrome().length;
  await click("nav:Apply");
  await p.getByText("2 applications are waiting").waitFor();
  assert.equal(chrome().length, quietly);
  set({ form: { ...ready, missing: [] } });
  await click("assist-continue");
  await ask.getByText("Send this to Aperture?").waitFor();
  // Closing during a review sends nothing, and both start over.
  await app.close();
  await launch();
  await click("nav:Apply");
  await p.getByText("2 applications are waiting").waitFor();
  assert.equal(sends().length, notSent);
  await click("assist-continue");
  await ask.getByText("Send this to Aperture?").waitFor();
  await ask.locator(".primary").click();
  await ask.getByText("Send this to Wonka?").waitFor();
  await ask.locator(".primary").click();
  await p.getByText("Applied to Wonka").waitFor();
  assert.equal(sends().length, notSent + 2);
  // One that was sent is never offered again.
  await app.close();
  await launch();
  await click("nav:Apply");
  await p.getByRole("heading", { name: "Open jobs" }).waitFor();
  assert.equal(await p.locator(".assist").count(), 0);

  // The automated window never opens Simplify's own pages.
  assert.match(
    (await p.evaluate((url) => api.applyStart(url), link(9))).error,
    /everyday Chrome/,
  );

  // One button picks a job that fits and fills it in, without asking first.
  set({
    aimed: [
      ["a1", "Backend Engineer", "Soylent", true],
      ["a2", "Backend Engineer", "Tyrell", true],
      ["a3", "Principal Architect", "Weyland", false],
    ].map(([id, title, company, fits], n) => ({
      ...{ id, title, company, fits, url: link("aim" + n) },
      why: "Go and Postgres, 4 years",
    })),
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
  const first = ask.getByText(/Send this to (Soylent|Tyrell)/);
  await first.waitFor();
  assert.match(
    calls().findLast((c) => /^Call search_jobs/.test(c.input ?? "")).input,
    /"Backend Engineer", and ask for no more than 5 years.*"Go, Postgres"/,
  );
  assert.doesNotMatch(await p.locator("body").innerText(), /\$\{|undefined/);
  // A near miss is not offered in the list either.
  assert.equal(await p.locator(".job", { hasText: "Weyland" }).count(), 0);
  const other = (await first.innerText()).includes("Soylent")
    ? "Soylent"
    : "Tyrell";
  await ask.locator(".primary").click();
  await p.getByText("Applied to " + other).waitFor();
  all = await jobs();
  assert.equal(at(other).status, "Applied");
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
  await p.locator(".job").first().waitFor();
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
  // What was sent can be read from the role.
  await click("nav:Applications");
  await p
    .locator("button.record", { hasText: "Globex" })
    .locator("b")
    .first()
    .click();
  await p.locator('#pane [data-do^="sent:"]').click();
  await ask.getByText("Sent to Globex").waitFor();
  assert.match(await ask.innerText(), /I moved 14 services/);
  await ask.locator(".shots img").nth(1).waitFor();
  await shot("sent");
  await p.keyboard.press("Escape");
  // Each answer in one Chrome session counts once, not as a running total.
  await click("nav:AI tools");
  await click("usage");
  // Both plans, and never the account they belong to.
  const left = ask.locator("#left tbody");
  await left.getByText("93%").waitFor();
  assert.match(
    await left.innerText(),
    /Claude Code\s+Session\s+57%[^]+Weekly, Fable\s+5%[^]+Codex\s+Session\s+96%/,
  );
  const cells = ask
    .locator("tr", { hasText: "Filling in applications" })
    .locator("td");
  const [, , requests, tokens, price] = await cells.allInnerTexts();
  assert.equal(tokens, requests + "K");
  assert.equal(price, `$${requests}.00`);
  await shot("usage");
  await p.keyboard.press("Escape");
  // Apply shows today's use and the plan that fills in the forms.
  await click("nav:Apply");
  const meter = p.locator("#spend");
  await meter.getByText(/57% left until .+, 72% left this week$/).waitFor();
  assert.match(await meter.innerText(), /Used here today: \d+ requests, \S+K/);
  await shot("meter");
  const again = async (world, text) => {
    set(world);
    await p.reload();
    await click("nav:Apply");
    await meter.getByText(text).waitFor();
  };
  await again({ used: 90 }, /10% left until .+Running low$/);
  await shot("meter-low");
  await again({ key: true }, "Claude plan: what is left is not reported");
  set({ used: 43, key: false });
  // Backups accept the new fields.
  await p.evaluate(async () => {
    const { validateBackup } = await import("./backup.js");
    const { current } = await api.load();
    validateBackup({ config: current.config, real: current.real });
  });
  // Pictures of a role nothing remembers go at the next start, others stay.
  const orphan = path.join(tmp, "screenshots", crypto.randomUUID() + ".rjp");
  fs.writeFileSync(orphan, "x");
  await app.close();
  await launch();
  assert.ok(!fs.existsSync(orphan) && fs.existsSync(shots));
  assert.deepEqual(errors, []);
  console.log("Simplify tests passed", tmp);
} catch (e) {
  console.log(tmp, errors);
  await p?.screenshot({ path: path.join(tmp, "failed.png") }).catch(() => {});
  throw e;
} finally {
  await app.close().catch(() => {});
  fs.rmSync(folder, { recursive: true, force: true });
}
