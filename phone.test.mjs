// A phone finding jobs and applying through the real relay, which runs here in
// Cloudflare's own local runtime. Simplify is a stand-in, as in
// simplify.test.mjs. Nothing leaves this computer.
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { _electron, chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as c from "./app/phone/link.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-phone-"));
const bin = path.join(tmp, "bin");
const log = path.join(tmp, "calls.jsonl");
const world = path.join(tmp, "world.json");
fs.mkdirSync(bin);
const job = (id, title, company, more) => ({
  ...{ id, title, company, autopilot: true, fits: true, location: "Remote" },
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
    job("j3", "Data Engineer", "Hooli", { autopilot: false }),
  ],
  typed: [
    job("t1", "Go Developer", "Soylent"),
    job("t2", "Go Engineer", "Tyrell"),
    job("t3", "Chef", "Diner", { fits: false }),
  ],
  ready: {
    missing: [],
    credits: 9,
    resumes: [
      { id: "r1", name: "Old" },
      { id: "r2", name: "Main", main: true },
    ],
  },
  apply: {
    t1: { submission: "s1", status: "SUBMITTED" },
    t2: { submission: "s2", status: "QUEUED" },
  },
});
fs.writeFileSync(
  path.join(bin, "fake.cjs"),
  `const fs=require("fs"),a=process.argv.slice(2).join(" "),w=JSON.parse(fs.readFileSync(${JSON.stringify(world)},"utf8"));
const say=(v)=>console.log(typeof v==="string"?v:JSON.stringify(v));
if(a==="auth status")say({loggedIn:true});
else if(a==="mcp get simplify")say("Status: Connected\\nURL: https://mcp.simplify.jobs/mcp");
else{const input=fs.readFileSync(0,"utf8");fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(input)+"\\n");
const use=(name,out)=>{say({type:"assistant",message:{content:[{type:"tool_use",id:name,name:"mcp__simplify__"+name,input:{}}]}});
say({type:"user",message:{content:[{type:"tool_result",tool_use_id:name,content:[{type:"text",text:out}]}]}})};
const end=(v)=>say({type:"result",is_error:false,result:JSON.stringify(v)});
say({type:"system",subtype:"init",mcp_servers:[{name:"simplify",status:"connected"}]});
if(input.includes("search_jobs"))end(input.includes("request from me")?w.typed:w.matches);
else if(input.includes("get_auto_apply_credits")){use("get_auto_apply_settings","Tailor resume: on");end(w.ready)}
else if(/^I confirmed/.test(input)){use("auto_apply_to_job","ok");end(w.apply[input.match(/job ID "([^"]+)"/)[1]])}
else if(input.includes("get_application_status"))end(w.status)}`,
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
const sent = () => calls().filter((x) => /^I confirmed/.test(x));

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
async function join(base, link) {
  const [room, code] = new URL(link).hash.slice(1).split(".");
  const mine = await c.newPair(),
    nonce = c.encode(c.random());
  const hello = { pair: await c.pairOf(code), key: mine.raw, nonce };
  const line = await raw(base, room, hello);
  const { data } = await line.next();
  if (data.refused) return { refused: true };
  const key = await c.keyFrom(await c.deviceKey(mine, data.key, code, "phone"));
  const sealed = await c.channel(key, nonce, data.nonce, "phone");
  const say = async (v) => {
    const text = await sealed.seal(v);
    line.send(text);
    return text;
  };
  await say({ type: "hello", name: "Second phone" });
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
  // A job title stays text, and one that needs Chrome cannot be picked.
  assert.equal(await phone.locator("#lists img").count(), 0);
  assert.equal(await phone.locator("#lists input").count(), 2);
  await p.keyboard.press("Escape");

  // What is typed on the phone reaches Simplify, and only good fits return.
  await phone.locator("#request").fill("remote Go jobs");
  await phone.getByText("Find jobs").click();
  await phone.getByText("Soylent").waitFor();
  assert.match(calls().at(-1), /request from me: "remote Go jobs"/);
  assert.equal(await phone.getByText("Diner").count(), 0);

  // Nothing is sent before the last step on the phone.
  await phone.locator(".job", { hasText: "Soylent" }).locator("input").check();
  await phone.locator(".job", { hasText: "Tyrell" }).locator("input").check();
  await shot(phone, "phone-picked");
  await phone.locator("footer button").click();
  await phone.getByText("it can’t be undone").waitFor();
  assert.equal(await phone.locator("#resume").inputValue(), "r2");
  assert.match(await phone.locator("dialog").innerText(), /2 of your 9 credit/);
  assert.equal(sent().length, 0);
  await shot(phone, "phone-confirm");
  await phone.getByText("Submit 2 applications").click();
  await phone.getByText("Recently applied").waitFor();
  await phone.getByText("Autopilot is working on it").waitFor();
  assert.equal(sent().length, 2);
  assert.match(sent()[0], /"t1".*"r2".*Tailor resume: on/);
  const at = async (name) => (await jobs()).find((x) => x.company === name);
  assert.equal((await at("Soylent")).status, "Applied");
  assert.equal((await at("Tyrell")).run, "s2");
  await shot(phone, "phone-sent");
  set({ status: { submission: "s2", status: "SUBMITTED" } });
  await phone.getByText("Check", { exact: true }).click();
  await until(
    async () => (await at("Tyrell")).status === "Applied",
    "the status check",
  );

  // The relay saw none of it.
  assert.ok(frames.length > 10);
  assert.doesNotMatch(frames.join("\n"), /Soylent|remote Go|iPhone|Main/);
  const file = fs.readFileSync(path.join(tmp, "phones.rjp"), "latin1");
  assert.doesNotMatch(file, /iPhone|secret/);

  // A code works once, and knowing the room is not enough to get in.
  assert.ok((await join(base, link)).refused);
  const nonce = c.encode(c.random());
  const stranger = await raw(base, room, { device: "someone", nonce });
  assert.ok((await stranger.next()).data.refused);
  assert.equal(await stranger.next(), null);
  const { devices } = await p.evaluate(() => api.phones());
  const copycat = await raw(base, room, { device: devices[0].id, nonce });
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

  // A second phone, trying to apply twice and to use the first one's offer.
  set({
    matches: [job("k1", "SRE", "Umbrella"), job("k2", "QA Engineer", "Wayne")],
    apply: {
      k1: { submission: "s3", status: "SUBMITTED" },
      k2: { submission: "s4", status: "SUBMITTED" },
    },
  });
  const pair = () =>
    p.evaluate(() => api.phonePair()).then((v) => v.pairing.link);
  const two = await join(base, await pair());
  assert.equal((await two.ask("find", { request: "" })).found, 2);
  await two.ask("state");
  const key = two.state.jobs.find((x) => x.company === "Umbrella").key;
  const before = sent().length;
  assert.ok((await two.ask("submit", { offer: "", resume: "r2" })).error);
  assert.ok((await two.ask("prepare", { keys: ["nope"] })).error);
  const { offer } = await two.ask("prepare", { keys: [key], device: "x" });
  const go = { offer, resume: "r2" };
  assert.equal((await two.ask("submit", go)).sent, 1);
  assert.match((await two.ask("submit", go)).error, /already used/);
  await until(
    async () => (await at("Umbrella")).status === "Applied",
    "the application",
  );
  assert.equal(sent().length, before + 1);
  // Without credits nothing can be prepared.
  set({ ready: { missing: [], credits: 0, resumes: [{ id: "r1" }] } });
  await two.ask("state");
  const rest = two.state.jobs.find((x) => x.company === "Wayne").key;
  assert.match(
    (await two.ask("prepare", { keys: [rest] })).error,
    /0 Autopilot credits/,
  );
  // A repeated message ends the connection, and so does an unknown request.
  const again = await two.say({ type: "state", id: "again" });
  two.send(again);
  await until(two.closed, "the repeated message to be refused");
  const three = await join(base, await pair());
  await three.say({ type: "export", id: "x" });
  await until(three.closed, "the unknown request to be refused");

  // The phone notices a closed app and comes back by itself.
  await app.close();
  await phone.getByText("Computer offline").waitFor();
  await shot(phone, "phone-offline");
  await launch(base);
  await phone.getByText("Connected", { exact: true }).waitFor();
  await phone.reload();
  await phone.getByText("Wayne").waitFor();
  assert.equal(
    await phone.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
    0,
  );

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
  await p.locator(".setting", { hasText: "iPhone" }).locator("button").click();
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
}
