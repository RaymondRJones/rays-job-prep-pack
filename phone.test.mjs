// A phone finding, picking and applying to jobs through the real relay, which runs here in
// Cloudflare's own local runtime. Simplify is a stand-in, as in
// simplify.test.mjs. Nothing leaves this computer.
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { _electron, chromium } from "playwright-core";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import * as c from "./app/phone/link.mjs";
import { seal, subscription } from "./app/push.cjs";

// The example in RFC 8291, so that real browsers can read what is sent.
const b64 = (text) => Buffer.from(text, "base64url");
const sender = crypto.createECDH("prime256v1");
sender.setPrivateKey(b64("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"));
const example = {
  p256dh:
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
};
assert.equal(
  seal(
    "When I grow up, I want to be a watermelon",
    example,
    b64("DGv6ra1nlYgDCS1FRnbzlw"),
    sender,
  ).toString("base64url"),
  "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
);
// A phone can only name the services phones really use.
for (const [endpoint, good] of [
  ["https://fcm.googleapis.com/fcm/send/a", true],
  ["https://web.push.apple.com/a", true],
  ["https://updates.push.services.mozilla.com/wpush/v2/a", true],
  ["http://fcm.googleapis.com/a", false],
  ["https://fcm.googleapis.com:8443/a", false],
  ["https://evilpush.apple.com/a", false],
  ["https://push.apple.com.evil.example/a", false],
  ["https://127.0.0.1/a", false],
  ["nonsense", false],
])
  assert.equal(!!subscription({ endpoint, keys: example }), good, endpoint);
assert.equal(
  subscription({ endpoint: "https://web.push.apple.com/a", keys: {} }),
  null,
);

// Stands in for the service of a phone's browser, and for the browser's key.
const browser = crypto.createECDH("prime256v1");
const theirs = {
  p256dh: browser.generateKeys("base64url"),
  auth: crypto.randomBytes(16).toString("base64url"),
};
const pushed = [];
let answer = 201;
const service = http.createServer(async (req, res) => {
  const parts = [];
  for await (const x of req) parts.push(x);
  pushed.push({ headers: req.headers, body: Buffer.concat(parts) });
  res.writeHead(answer).end();
});
await new Promise((done) => service.listen(0, "127.0.0.1", done));
const pushes = "http://127.0.0.1:" + service.address().port;
function unseal(body) {
  const salt = body.subarray(0, 16),
    key = body.subarray(21, 86);
  const derive = (from, salted, info, size) =>
    Buffer.from(crypto.hkdfSync("sha256", from, salted, info, size));
  const shared = derive(
    browser.computeSecret(key),
    b64(theirs.auth),
    Buffer.concat([
      Buffer.from("WebPush: info\0"),
      browser.getPublicKey(),
      key,
    ]),
    32,
  );
  const open = crypto.createDecipheriv(
    "aes-128-gcm",
    derive(shared, salt, "Content-Encoding: aes128gcm\0", 16),
    derive(shared, salt, "Content-Encoding: nonce\0", 12),
  );
  open.setAuthTag(body.subarray(-16));
  const text = Buffer.concat([
    open.update(body.subarray(86, -16)),
    open.final(),
  ]);
  assert.equal(text.at(-1), 2);
  return text.subarray(0, -1).toString();
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-phone-"));
const bin = path.join(tmp, "bin");
const log = path.join(tmp, "calls.jsonl");
const world = path.join(tmp, "world.json");
fs.mkdirSync(bin);
const job = (id, title, company, more) => ({
  ...{ id, title, company, fits: true, location: "Remote" },
  ...{ pay: "$150k", url: "https://jobs.example.com/" + id, posted: "Dec 30" },
  ...{ why: "Fits your stack", ...more },
});
const set = (v) =>
  fs.writeFileSync(
    world,
    JSON.stringify({ ...JSON.parse(fs.readFileSync(world, "utf8")), ...v }),
  );
fs.writeFileSync(world, "{}");
set({
  matches: [
    job("j1", "Platform Engineer", "Globex"),
    job("j2", "<img src=x onerror=alert(1)>", "Initech"),
    job("j3", "Data Engineer", "Hooli"),
  ],
  typed: [
    job("t1", "Go Developer", "Soylent"),
    job("t2", "Go Engineer", "Tyrell"),
    job("t3", "Chef", "Diner", { fits: false }),
  ],
});
fs.writeFileSync(
  path.join(bin, "fake.cjs"),
  `const fs=require("fs"),a=process.argv.slice(2).join(" "),w=JSON.parse(fs.readFileSync(${JSON.stringify(world)},"utf8"));
const say=(v)=>console.log(typeof v==="string"?v:JSON.stringify(v));
if(a==="auth status")say({loggedIn:true});
else if(a==="mcp get simplify")say("Status: Connected\\nURL: https://mcp.simplify.jobs/mcp");
else if(a.includes("--chrome")){
// Fills in and sends, like the one in simplify.test.mjs.
process.stdin.setEncoding("utf8").on("data",(d)=>{for(const line of d.trim().split("\\n")){const input=JSON.parse(line).message.content;
fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({chrome:input})+"\\n");
say({type:"result",is_error:false,result:JSON.stringify(/approved submitting/.test(input)?{submitted:true,confirmation:"Thank you"}:w.form)})}})}
else if(a.startsWith("-p")&&!fs.existsSync("simplify.json")){const input=fs.readFileSync(0,"utf8");
fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({answers:input})+"\\n");
say({type:"result",is_error:false,result:JSON.stringify({answers:JSON.parse(input).questions.map((x)=>({id:x.id,...w.answers[x.question]}))})})}
else{const input=fs.readFileSync(0,"utf8");fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({input,tools:process.argv[process.argv.indexOf("--allowedTools")+1]})+"\\n");
const use=(name,out,input={})=>{say({type:"assistant",message:{content:[{type:"tool_use",id:name,name:"mcp__simplify__"+name,input}]}});
say({type:"user",message:{content:[{type:"tool_result",tool_use_id:name,content:[{type:"text",text:out}]}]}})};
const end=(v)=>say({type:"result",is_error:false,result:JSON.stringify(v)});
say({type:"system",subtype:"init",mcp_servers:[{name:"simplify",status:"connected"}]});
if(input.includes("search_jobs")){const found=input.includes("request from me")?w.typed:w.matches;
use("search_jobs",JSON.stringify({items:w.real??found}));end(found)}}`,
);
const windows = process.platform === "win32";
const fake = `"${process.execPath}" "${path.join(bin, "fake.cjs")}"`;
fs.writeFileSync(
  path.join(bin, "claude" + (windows ? ".cmd" : "")),
  windows ? `@${fake} %*\r\n` : `#!/bin/sh\nexec ${fake} "$@"\n`,
  { mode: 0o755 },
);
const logged = () =>
  fs.existsSync(log)
    ? fs.readFileSync(log, "utf8").trim().split("\n").map(JSON.parse)
    : [];
const searches = () => logged().filter((x) => x.input);
const calls = () => searches().map((x) => x.input);
const tools = () => searches().map((x) => x.tools);

const relay = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    scriptPath: "relay/worker.js",
    compatibilityDate: "2026-12-01",
    durableObjects: { ROOMS: { className: "Room", useSQLite: true } },
    ratelimits: {
      CONNECTS: { namespace_id: "1001", simple: { limit: 60, period: 60 } },
    },
    assets: {
      directory: "app/phone",
      binding: "ASSETS",
      run_worker_first: ["/room/*"],
      routerConfig: { has_user_worker: true },
    },
  }),
);
const errors = [];
let app, p, chrome, phone;
const launch = async (address) => {
  app = await _electron.launch({
    args: [".", "--user-data-dir=" + tmp, "--use-mock-keychain"],
    env: {
      ...process.env,
      ...{ USERPROFILE: tmp, HOME: tmp, RAY_PHONE_RELAY: address },
      RAY_TEST_PUSH: pushes,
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
  // What this computer has installed must not change the result.
  await app.evaluate(() => {
    const { ipcMain } = process
      .getBuiltinModule("node:module")
      .createRequire(process.cwd() + "/")("electron");
    const ready = { claude: true, chrome: true, helper: true, simplify: true };
    ipcMain.removeHandler("assistReady");
    ipcMain.handle("assistReady", () => ready);
    // Keeps what would show up outside the window.
    globalThis.shown = [];
    ipcMain.removeHandler("notify");
    ipcMain.handle("notify", (_, text) => shown.push(text) > 0);
  });
  await p.evaluate(() => (document.hasFocus = () => false));
};
const click = (s) => p.locator(`[data-do="${s}"]`).first().click();
const jobs = () =>
  p.evaluate(() => api.load().then((v) => v.current.real.jobs));
const shot = (page, name) =>
  page.screenshot({ path: path.join(tmp, name + ".png") });
const until = async (check, what) => {
  for (let i = 0; i < 150; i++) {
    if (await check()) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw Error("Timed out waiting for " + what);
};

// A phone without a page, to try what the page never would.
async function raw(base, room, first) {
  const ws = new WebSocket(
    base.replace("http", "ws") + "room/" + room + "?as=phone",
  );
  const got = [],
    waiting = [];
  let closed = false;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    waiting.length ? waiting.shift()(m) : got.push(m);
  };
  ws.onclose = () => {
    closed = true;
    for (const done of waiting) done(null);
  };
  const next = () =>
    got.length || closed
      ? Promise.resolve(got.shift() ?? null)
      : new Promise((done) => waiting.push(done));
  assert.deepEqual(await next(), { online: true });
  const send = (data) => ws.send(JSON.stringify({ data }));
  send(first);
  return { send, next, close: () => ws.close(), closed: () => closed };
}
async function join(base, link, approve = true) {
  const [room, code] = new URL(link).hash.slice(1).split(".");
  const mine = await c.newPair();
  const hello = { v: 1, key: mine.raw, nonce: c.encode(c.random()) };
  hello.pair = await c.pairOf(code);
  const line = await raw(base, room, hello);
  const { data } = await line.next();
  if (data.refused) return { refused: true };
  const key = await c.keyFrom(await c.deviceKey(mine, data.key, code, "phone"));
  const sealed = await c.channel(key, mine, hello, data, "phone");
  const say = async (v) => {
    const text = await sealed.seal(v);
    line.send(text);
    return text;
  };
  await say({ type: "hello", name: "Second phone" });
  const number = await c.numberOf(key);
  if (!approve) return { ...line, say, number };
  await until(
    () => p.evaluate((n) => api.phoneApprove(n), number),
    "the computer to ask",
  );
  assert.equal((await sealed.open((await line.next()).data)).type, "welcome");
  let n = 0;
  return {
    ...line,
    say,
    room,
    device: data.device,
    // Sends one request and waits for its answer.
    async ask(type, more) {
      const id = "q" + ++n;
      await say({ ...more, type, id });
      for (;;) {
        const m = await line.next();
        if (!m) return null;
        const v = await sealed.open(m.data);
        if (v.re === id) return v;
        if (v.type === "state") this.state = v.state;
      }
    },
  };
}

try {
  const base = (await relay.ready).href;
  // Without a relay address, nothing about phones is offered.
  await launch("");
  await click("nav:Apply");
  assert.equal(await p.locator('[data-do="phone"]').count(), 0);
  assert.equal((await p.evaluate(() => api.phones())).available, false);
  await app.close();

  await launch(base);
  await click("nav:Apply");
  await click("hub-matches");
  await p.locator(".job", { hasText: "Globex" }).waitFor();
  // Nothing connects before someone adds a phone.
  assert.ok(!fs.existsSync(path.join(tmp, "phones.rjp")));
  await click("phone");
  await click("phoneAdd");
  await p.getByText("Waiting for your phone").waitFor();
  await shot(p, "pair");
  const { link } = (await p.evaluate(() => api.phones())).pairing;
  fs.writeFileSync(path.join(tmp, "link.txt"), link);
  const room = new URL(link).hash.slice(1, 44);

  // The phone opens the link and gets the same list.
  chrome = await chromium.launch({ channel: "chrome" });
  const context = await chrome.newContext({
    ...{ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 },
    ...{ isMobile: true, hasTouch: true },
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)",
  });
  phone = await context.newPage();
  phone.setDefaultTimeout(15000);
  phone.on("pageerror", (e) => errors.push("phone: " + e.message));
  phone.on("console", (m) => {
    if (["error", "warning"].includes(m.type()))
      errors.push("phone: " + m.text());
  });
  const frames = [];
  phone.on("websocket", (ws) => {
    for (const side of ["framesent", "framereceived"])
      ws.on(side, (f) => frames.push(String(f.payload)));
  });
  const response = await phone.goto(link);
  // A link alone connects nothing. Both people have to say yes.
  await phone.getByText("Connect this phone?").waitFor();
  assert.equal(frames.length, 0);
  await shot(phone, "phone-ask");
  await phone.getByText("Connect", { exact: true }).click();
  await p.getByText("Is this your phone?").waitFor();
  const shown = await phone.locator(".number").innerText();
  assert.match(shown, /^\d{3} \d{3}$/);
  assert.equal(await p.locator("#phone .number").innerText(), shown);
  assert.equal((await p.evaluate(() => api.phones())).devices.length, 0);
  await shot(p, "approve");
  await shot(phone, "phone-approve");
  await click("phoneApprove");
  assert.match(
    response.headers()["content-security-policy"] ?? "",
    /default-src 'none'/,
  );
  await phone.getByText("Globex").waitFor();
  assert.equal(new URL(phone.url()).hash, "");
  await p.locator("#phone h3", { hasText: "iPhone" }).waitFor();
  await p.getByText("Connected now").waitFor();
  await shot(p, "paired");
  await shot(phone, "phone-jobs");
  // A job title stays text, and nothing is picked beforehand.
  assert.equal(await phone.locator("#lists img").count(), 0);
  assert.equal(await phone.locator("#lists input").count(), 3);
  assert.equal(await phone.locator("#lists input:checked").count(), 0);
  await p.keyboard.press("Escape");

  // What is typed on the phone reaches Simplify, and only good fits return.
  await phone.locator("#request").fill("remote Go jobs");
  await phone.getByText("Find jobs").click();
  await phone.getByText("Soylent").waitFor();
  assert.match(calls().at(-1), /request from me: "remote Go jobs"/);
  assert.equal(await phone.getByText("Diner").count(), 0);

  // Picked jobs wait on the computer, where the person applies.
  for (const name of ["Soylent", "Tyrell"])
    await phone.locator(".job", { hasText: name }).locator("input").check();
  await shot(phone, "phone-picked");
  await phone.getByText("Save 2 jobs for my computer").click();
  await phone.getByText("Waiting on your computer").waitFor();
  const at = async (name) => (await jobs()).find((x) => x.company === name);
  assert.equal((await at("Soylent")).status, "Saved");
  await p.keyboard.press("Escape");
  await p.getByRole("heading", { name: "From your phone" }).waitFor();
  assert.equal(await p.getByText("Picked on your phone").count(), 2);
  await shot(p, "from-phone");
  await shot(phone, "phone-waiting");
  await click("hub-phone");
  assert.match(
    await p.locator("dialog").innerText(),
    /Apply to 2 jobs[^]*Soylent[^]*before it is sent/,
  );
  await p.keyboard.press("Escape");
  // Saying that one was applied to takes a second yes.
  const soylent = phone.locator(".job", { hasText: "Soylent" });
  await soylent.getByText("I applied").click();
  await phone.getByText("Did you apply to Soylent?").waitFor();
  await shot(phone, "phone-applied");
  assert.equal((await at("Soylent")).status, "Saved");
  await phone.getByText("Yes, I applied").click();
  await until(
    async () => (await at("Soylent")).status === "Applied",
    "the phone's answer",
  );
  // Taking a pick back also takes back the role it added, unless it was used.
  const tyrell = phone.locator(".job", { hasText: "Tyrell" });
  await tyrell.getByText("Remove", { exact: true }).click();
  await until(async () => !(await at("Tyrell")), "the role to go");
  await tyrell.locator("input").waitFor();

  // The relay saw none of it.
  assert.ok(frames.length > 10);
  assert.doesNotMatch(frames.join("\n"), /Soylent|remote Go|iPhone/);
  const file = fs.readFileSync(path.join(tmp, "phones.rjp"), "latin1");
  assert.doesNotMatch(file, /iPhone|secret/);

  // A code works once, and knowing the room is not enough to get in.
  assert.ok((await join(base, link)).refused);
  const nonce = c.encode(c.random());
  const { raw: fresh } = await c.newPair();
  const first = { v: 1, nonce, key: fresh };
  const stranger = await raw(base, room, { ...first, device: "someone" });
  assert.ok((await stranger.next()).data.refused);
  assert.equal(await stranger.next(), null);
  const { devices } = await p.evaluate(() => api.phones());
  const old = await raw(base, room, { ...first, v: 0 });
  assert.equal((await old.next()).data.refused, "version");
  const copycat = await raw(base, room, { ...first, device: devices[0].id });
  await copycat.next();
  copycat.send(c.encode(c.random(80)));
  assert.equal(await copycat.next(), null);
  // Nor can anyone else pose as the computer.
  const fraud = new WebSocket(base.replace("http", "ws") + "room/" + room);
  const code = await new Promise((done) => {
    fraud.onopen = () => fraud.send('{"secret":"guess"}');
    fraud.onclose = (e) => done(e.code);
  });
  assert.equal(code, 1008);
  // Other websites cannot open a connection.
  const other = await relay.dispatchFetch(base + "room/" + room, {
    headers: { Upgrade: "websocket", Origin: "https://evil.example" },
  });
  assert.equal(other.status, 403);

  // Strangers who know the room cannot crowd out the computer or a phone.
  const url = base.replace("http", "ws") + "room/" + room;
  const crowd = [];
  for (let i = 0; i < 30; i++) {
    const ws = new WebSocket(url + (i % 2 ? "?as=phone" : ""));
    await new Promise((done) => (ws.onopen = ws.onerror = done));
    crowd.push(ws);
  }
  await phone.reload();
  await phone.getByText("Connected", { exact: true }).waitFor();
  assert.ok((await p.evaluate(() => api.phones())).online);
  for (const ws of crowd) ws.close();
  // A stranger gets only a few messages in total, however slowly.
  const slow = new WebSocket(url + "?as=phone");
  await new Promise((done) => (slow.onopen = done));
  const over = new Promise((done) => (slow.onclose = done));
  for (let i = 0; i < 8 && slow.readyState === 1; i++) {
    slow.send('{"data":null}');
    await new Promise((done) => setTimeout(done, 50));
  }
  await over;
  // Nor can they flood it.
  const flood = new WebSocket(url + "?as=phone");
  await new Promise((done) => (flood.onopen = done));
  const ended = new Promise((done) => (flood.onclose = (e) => done(e.code)));
  for (let i = 0; i < 500; i++) flood.send('{"data":"x"}');
  assert.ok([1008, 4000].includes(await ended));

  // A code is void once its window closes or the person says no.
  await click("phone");
  await click("phoneAdd");
  await p.locator(".qr").waitFor();
  const unseen = (await p.evaluate(() => api.phones())).pairing.link;
  const photo = await join(base, unseen, false);
  await p.getByText("Is this your phone?").waitFor();
  // Someone who was not approved gets nothing, and a guess does not help.
  assert.equal(await p.evaluate(() => api.phoneApprove("000 00x")), false);
  await photo.say({ type: "state", id: "a" });
  await until(photo.closed, "the phone without a yes to be refused");
  await p.keyboard.press("Escape");
  await until(
    async () => !(await p.evaluate(() => api.phones())).pairing,
    "the code to end",
  );
  assert.ok((await join(base, unseen)).refused);

  // What the AI says about a job does not count, only what Simplify returned.
  set({
    matches: [
      job("m1", "Dream Job", "Famous", { url: "https://evil.example/" }),
      job("m9", "Made up", "Nowhere"),
      job("m2", "Welder", "Acme"),
      job("m2", "Welder", "Acme again"),
    ],
    real: [job("m1", "Night Shift", "Obscure"), job("m2", "Welder", "Acme")],
  });
  const pair = () =>
    p.evaluate(() => api.phonePair()).then((v) => v.pairing.link);
  const two = await join(base, await pair());
  assert.equal((await two.ask("find", { request: "" })).found, 2);
  await two.ask("state");
  const [offered] = two.state.jobs;
  assert.equal(offered.company, "Obscure");
  assert.equal(offered.url, "https://jobs.example.com/m1");
  // A search only gets tools for jobs and preferences, whatever it asks for.
  assert.deepEqual(
    [...new Set(tools())],
    [
      ["search_jobs", "get_my_matches", "get_job", "get_preferences"]
        .map((name) => "mcp__simplify__" + name)
        .join(","),
    ],
  );
  // A phone can only name jobs that are on the list, and only its own picks.
  assert.ok((await two.ask("pick", { keys: ["nope"] })).error);
  assert.ok((await two.ask("pick", { keys: "match-m1" })).error);
  const other1 = (await at("Soylent")).id;
  assert.ok((await two.ask("unpick", { job: other1 })).error);
  assert.ok((await two.ask("applied", { job: other1 })).error);
  // Picking twice adds one role. One that was worked on is not taken back.
  const keys = [offered.key];
  const twice = [
    await two.ask("pick", { keys }),
    await two.ask("pick", { keys }),
  ];
  assert.equal(twice[0].picked, 1);
  assert.ok(twice[1].error);
  const { id } = await at("Obscure");
  await click("nav:Applications");
  await p.locator("button.record", { hasText: "Obscure" }).locator("b").click();
  await p.locator('#pane [data-next="next"]').fill("Call them");
  await p.keyboard.press("Tab");
  await until(async () => (await at("Obscure")).next, "the next step");
  await click("nav:Apply");
  await two.ask("unpick", { job: id });
  assert.equal((await at("Obscure")).next, "Call them");
  // Every field of the workspace still fits a backup.
  await p.evaluate(async () => {
    const { validateBackup } = await import("./backup.js");
    const { current } = await api.load();
    validateBackup({ config: current.config, real: current.real });
  });
  // A repeated message ends the connection, and so does an unknown request.
  const again = await two.say({ type: "state", id: "again" });
  two.send(again);
  await until(two.closed, "the repeated message to be refused");
  const three = await join(base, await pair());
  await three.say({ type: "export", id: "x" });
  await until(three.closed, "the unknown request to be refused");

  // A link from someone else does not replace the connection without a yes.
  const trap = base + "#" + c.encode(c.random()) + "." + c.encode(c.random());
  await phone.goto("about:blank");
  await phone.goto(trap);
  await phone.getByText("This replaces the computer").waitFor();
  await shot(phone, "phone-trap");
  // Leaving the page and coming back is not a yes either.
  const opened = frames.length;
  await phone.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await phone.waitForTimeout(500);
  assert.equal(frames.length, opened);
  await phone.getByText("Keep my current connection", { exact: true }).click();
  await phone.getByText("Connected", { exact: true }).waitFor();

  // The phone notices a closed app and comes back by itself.
  await app.close();
  await phone.getByText("Computer offline").waitFor();
  await shot(phone, "phone-offline");
  await launch(base);
  await phone.getByText("Connected", { exact: true }).waitFor();
  await phone.reload();
  await phone.getByText("Acme").waitFor();
  assert.equal(
    await phone.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
    0,
  );

  // Applying from a phone is off until someone turns it on at the computer.
  const ask = (question, more) => ({
    ...{ question, options: [], required: true, long: false, ...more },
  });
  set({
    form: {
      status: "ready",
      fields: [
        { question: "First name", value: "Ray <b>", source: "Resume" },
        { question: "Proudest work?", value: "I moved it.", source: "Draft" },
      ],
      missing: [
        ask("Clearance?", { options: ["Yes", "No"] }),
        ask("Level?", { options: ["Senior", "Staff"] }),
        ask("Best result?", { long: true }),
        ask("I accept the policy", { about: "privacy", options: ["I accept"] }),
        ask("Gender", { required: false }),
      ],
      agreed: ["Interview rules"],
    },
    answers: {
      "Clearance?": { answer: "", basis: "Do you hold one?" },
      "Level?": { answer: "Senior", basis: "Current title", guess: true },
      "Best result?": { answer: "Cut it by [how much?]", basis: "Resume" },
    },
  });
  const four = await join(base, await pair());
  // The list follows the answer, so the second one has the newest.
  const newest = async () => {
    await four.ask("state");
    await four.ask("state");
  };
  await newest();
  const acme = four.state.jobs.find((x) => x.company === "Acme").key;
  assert.equal(four.state.apply, false);
  assert.equal(four.state.run, undefined);
  assert.match((await four.ask("apply", { keys: [acme] })).error, /Turn on/);
  await phone.getByText("turn on Apply from my phone").waitFor();
  assert.ok(!logged().some((x) => x.chrome));
  await click("nav:Apply");
  await click("phone");
  await p.locator("#phone-apply").check();
  await shot(p, "apply-setting");
  // The phone asks for notifications, and the first one shows that they work.
  await context.grantPermissions(["notifications"]);
  await phone.evaluate(
    ([endpoint, keys]) => {
      PushManager.prototype.subscribe = async (options) => {
        window.subscribed = options;
        return {
          toJSON: () => ({ endpoint, keys }),
          unsubscribe: async () => (window.ended = true),
        };
      };
    },
    [pushes + "/phone", theirs],
  );
  const turnOn = phone.getByText("Turn on notifications", { exact: true });
  await turnOn.waitFor();
  await shot(phone, "phone-alerts");
  answer = 500;
  await turnOn.click();
  await phone.getByText("could not send a notification").waitFor();
  answer = 201;
  await turnOn.click();
  await phone.getByText("Turn off notifications").waitFor();
  assert.equal(await turnOn.count(), 0);
  assert.match(unseal(pushed.at(-1).body), /Notifications are on/);
  // Signed with the key the phone was given, for this service.
  const [, token, sentKey] = pushed
    .at(-1)
    .headers.authorization.match(/^vapid t=(\S+), k=(\S+)$/);
  const serverKey = Buffer.from(
    await phone.evaluate(() => [...subscribed.applicationServerKey]),
  );
  assert.equal(serverKey.toString("base64url"), sentKey);
  const [head, claims, signature] = token.split(".");
  assert.equal(JSON.parse(b64(claims)).aud, pushes);
  assert.ok(
    crypto.verify(
      "sha256",
      Buffer.from(head + "." + claims),
      {
        key: crypto.createPublicKey({
          format: "jwk",
          key: {
            ...{ kty: "EC", crv: "P-256" },
            x: serverKey.subarray(1, 33).toString("base64url"),
            y: serverKey.subarray(33).toString("base64url"),
          },
        }),
        dsaEncoding: "ieee-p1363",
      },
      b64(signature),
    ),
  );
  await p.getByText("Gets notifications").waitFor();
  await p.keyboard.press("Escape");
  // One tap starts it, and AI suggests answers before anyone is asked.
  await phone.locator(".job", { hasText: "Acme" }).locator("input").check();
  await phone.getByText("Apply to 1 job", { exact: true }).click();
  await phone.getByText("Ready for you").waitFor();
  await shot(phone, "phone-ready");
  await until(() => pushed.length === 3, "the notification");
  const news = unseal(pushed.at(-1).body);
  assert.equal(
    JSON.parse(news).text,
    "An application is ready to check. 2 questions need your answer",
  );
  // The computer says the same, for someone in another window.
  assert.ok((await app.evaluate(() => shown)).includes(JSON.parse(news).text));
  await p.getByText("Send this to Acme?").waitFor();
  assert.equal(await p.locator("dialog [name=m1]").inputValue(), "Senior");
  const given = JSON.parse(logged().findLast((x) => x.answers).answers);
  assert.deepEqual(
    given.questions.map((x) => x.question),
    ["Clearance?", "Level?", "Best result?"],
  );
  const sends = () =>
    logged().filter((x) => /approved submitting/.test(x.chrome ?? ""));
  // The phone shows it, and a tap on it opens the check.
  const cdp = await context.newCDPSession(phone);
  const found = new Promise((done) =>
    cdp.on("ServiceWorker.workerRegistrationUpdated", (v) => {
      const [x] = v.registrations.filter((r) => !r.isDeleted);
      if (x) done(x.registrationId);
    }),
  );
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.deliverPushMessage", {
    ...{ origin: new URL(base).origin, registrationId: await found },
    data: news,
  });
  const notices = () =>
    phone.evaluate(async () =>
      (await (await navigator.serviceWorker.ready).getNotifications()).map(
        (x) => x.title + ": " + x.body,
      ),
    );
  await until(async () => (await notices()).length, "it to show");
  assert.deepEqual(await notices(), [
    "RayJobPrep: An application is ready to check. 2 questions need your answer",
  ]);
  const [worker] = context.serviceWorkers();
  await worker.evaluate(async () => {
    const [notification] = await registration.getNotifications();
    dispatchEvent(new NotificationEvent("notificationclick", { notification }));
  });
  const sheet = phone.locator("#sheet");
  await sheet.getByText("Send this to Acme?").waitFor();
  assert.match(
    await sheet.innerText(),
    /Ray <b>[^]*Interview rules|Interview rules[^]*Ray <b>/,
  );
  assert.equal(await sheet.locator("[name=m1]").inputValue(), "Senior");
  assert.match(await sheet.innerText(), /A guess, so check it/);
  await shot(phone, "phone-check");
  assert.equal(
    await phone.evaluate(
      () => document.querySelector("#sheet").scrollWidth - innerWidth,
    ),
    0,
  );
  // Required answers, and gaps the AI left, hold it back.
  const submit = sheet.getByText("Submit application");
  await submit.click();
  await sheet.locator("[name=m3]").check();
  await sheet.locator("[name=m0]").selectOption("No");
  await submit.click();
  await sheet.getByText("in [brackets] before sending").waitFor();
  // Notes fill in what is empty and leave the rest as it was typed.
  set({
    answers: { "Best result?": { answer: "Cut it by 40%", basis: "Notes" } },
  });
  await sheet.locator("[name=m2]").fill("");
  await sheet.locator("[name=f1]").fill("I moved 14 services.");
  await sheet.locator("[name=notes]").fill("It was 40%");
  await sheet.getByText("Suggest answers").click();
  await sheet.getByText("Guesses are marked.").waitFor();
  assert.equal(await sheet.locator("[name=m2]").inputValue(), "Cut it by 40%");
  assert.equal(await sheet.locator("[name=m0]").inputValue(), "No");
  assert.equal(
    await sheet.locator("[name=f1]").inputValue(),
    "I moved 14 services.",
  );
  // An approval counts only for the form as it was shown, and complete.
  await newest();
  const { look } = four.state.run;
  assert.ok((await four.ask("submit", { look: "old", values: {} })).error);
  assert.ok((await four.ask("submit", { look, values: {} })).error);
  assert.ok((await four.ask("apply", { keys: ["nope"] })).error);
  assert.equal(sends().length, 0);
  assert.equal((await at("Acme")).status, "Saved");
  await phone.reload();
  await phone.getByText("Check and submit").click();
  // Everything typed is still there after the page was closed.
  assert.equal(await sheet.locator("[name=m2]").inputValue(), "Cut it by 40%");
  assert.ok(await sheet.locator("[name=m3]").isChecked());
  await sheet.locator("[name=m1]").selectOption("Staff");
  await submit.click();
  await phone.getByText("Applied to Acme.").waitFor();
  await shot(phone, "phone-sent");
  // Sent once, with what the phone showed, and a second yes does nothing.
  assert.ok((await four.ask("submit", { look, values: {} })).error);
  assert.equal(sends().length, 1);
  for (const words of ["Staff", "Cut it by 40%", "I moved 14 services."])
    assert.ok(sends()[0].chrome.includes(words), words);
  await until(
    async () => (await at("Acme")).status === "Applied",
    "the record",
  );
  assert.match(JSON.stringify((await at("Acme")).log), /approved it on iPhone/);
  assert.equal(await p.locator("dialog[open]").count(), 0);

  // Opened from a notification while the page was closed, with nothing to do.
  await phone.goto(base + "?check");
  await phone.getByText("Turn off notifications").waitFor();
  assert.equal(new URL(phone.url()).search, "");
  // A phone that no longer wants them is not asked again.
  answer = 410;
  await p.evaluate(() => api.phoneAlert("Anything"));
  const receives = async () =>
    (await p.evaluate(() => api.phones())).devices.some((x) => x.alerts);
  await until(async () => !(await receives()), "the address to be dropped");
  const before = pushed.length;
  await p.evaluate(() => api.phoneAlert("Anything"));
  // Nor can a phone name an address of its own choice.
  assert.ok(
    (
      await four.ask("alerts", {
        to: { endpoint: "https://evil.example/", keys: theirs },
      })
    ).error,
  );
  assert.equal(pushed.length, before);

  // iPhones need the page on the Home Screen, which starts without a link.
  const apple = async (standalone) => {
    const context = await chrome.newContext({
      ...{ viewport: { width: 390, height: 844 }, isMobile: true },
      ...{
        hasTouch: true,
        permissions: ["clipboard-read", "clipboard-write", "notifications"],
      },
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)",
    });
    await context.addInitScript((standalone) => {
      Object.defineProperty(navigator, "standalone", { value: standalone });
      if (!standalone) delete window.PushManager;
    }, standalone);
    return context.newPage();
  };
  const safari = await apple(false),
    home = await apple(true);
  await safari.goto(await pair());
  await safari.getByText("Copy for Home Screen", { exact: true }).click();
  await safari.getByText("Copied").waitFor();
  await shot(safari, "iphone-copy");
  const copied = await safari.evaluate(() => navigator.clipboard.readText());
  await home.goto(base);
  await home.locator("#code").fill("wrong");
  await home.getByText("Continue").click();
  await home.getByText("That is not a code").waitFor();
  await shot(home, "iphone-paste");
  await home.locator("#code").fill(copied);
  await home.getByText("Continue").click();
  await home.getByText("Connect", { exact: true }).click();
  const number = await home.locator(".number").innerText();
  await until(
    () => p.evaluate((n) => api.phoneApprove(n), number),
    "the computer to ask",
  );
  await home.getByText("Turn on notifications", { exact: true }).waitFor();
  await home.reload();
  await home.getByText("Turn on notifications", { exact: true }).waitFor();
  await safari.context().close();
  await home.context().close();

  // Sample data is never mixed with a real account.
  await click("nav:Overview");
  await click("backup");
  await p.locator("dialog [data-do=demo]").click();
  await phone.reload();
  await phone.getByText("showing sample data").waitFor();
  await p.locator("aside [data-do=demo]").click();

  // Removing a phone ends its access right away, and for good.
  await click("nav:Apply");
  await click("phone");
  const [mine] = (await p.evaluate(() => api.phones())).devices;
  await click("phoneRemove:" + mine.id);
  await phone.getByText("This phone is not connected").waitFor();
  await shot(phone, "phone-removed");
  await phone.reload();
  await phone.getByText("This phone is not connected").waitFor();
  while (await p.locator('[data-do^="phoneRemove"]').count()) {
    const left = await p.locator('[data-do^="phoneRemove"]').count();
    await p.locator('[data-do^="phoneRemove"]').first().click();
    await until(
      async () => (await p.locator('[data-do^="phoneRemove"]').count()) < left,
      "the phone to be removed",
    );
  }
  await until(
    async () => !(await p.evaluate(() => api.phones())).online,
    "the computer to disconnect",
  );
  assert.deepEqual(errors, []);
  console.log("Phone tests passed", tmp);
} catch (e) {
  console.log(tmp, errors);
  for (const [page, name] of [
    [p, "failed"],
    [phone, "failed-phone"],
  ])
    await page
      ?.screenshot({ path: path.join(tmp, name + ".png") })
      .catch(() => {});
  throw e;
} finally {
  await app?.close().catch(() => {});
  await chrome?.close().catch(() => {});
  await relay.dispose();
  service.close();
}
