// The update notice and problem reports. A local stand-in answers for GitHub.
import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import updates from "./app/updates.cjs";
const { compare, newest, parse, updater } = updates;
const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const release = (tag_name, more) => ({ tag_name, draft: false, ...more });

// Versions, oldest first.
const order = [
  "1.0.0-alpha",
  "1.0.0-alpha.1",
  "1.0.0-alpha.9",
  "1.0.0-alpha.10",
  "1.0.0-alpha.beta",
  "1.0.0-beta.2",
  "1.0.0-rc.1",
  "1.0.0",
  "1.0.1-alpha.1",
  "1.9.0",
  "1.10.0",
  "2.0.0",
];
order.forEach((a, i) =>
  order.forEach((b, j) =>
    assert.equal(
      Math.sign(compare(parse(a), parse("v" + b))),
      Math.sign(i - j),
      a + " against " + b,
    ),
  ),
);
for (const bad of [
  ...["", "latest", "v1.2", "1.2.3.4", "v01.0.0", "1.0.0-", "1.0.0-alpha..1"],
  ...["1.0.0-alpha.01", "9999999.0.0", "1.0.0-99999999", "v9.0.0/../../evil"],
  ...["9.0.0\n", "9.0.0?x=1", "9.0.0-<img>", "9.0.0-" + "a".repeat(60)],
  ...[null, undefined, 9, {}, ["9.0.0"]],
])
  assert.equal(parse(bad), null, JSON.stringify(bad));
const now = "1.0.0-alpha.9";
for (const [list, expected] of [
  [[release("v1.0.0-alpha.9"), release("v1.0.0-alpha.10")], "1.0.0-alpha.10"],
  // GitHub sorts by date, so the newest version can be anywhere.
  [[release("v1.0.0-alpha.10"), release("v1.0.1"), release("v1.0.0")], "1.0.1"],
  [[release("v1.0.0-alpha.9")], ""],
  [[release("v1.0.0-alpha.8"), release("v0.9.0")], ""],
  [[release("v2.0.0", { draft: true })], ""],
  [[null, 7, {}, { tag_name: "v2.0.0" }, release("v2")], ""],
  [[], ""],
  [{ message: "API rate limit exceeded" }, ""],
  [null, ""],
])
  assert.equal(newest(list, now), expected, JSON.stringify(list));

// The request, against a real server on this computer.
let respond,
  requests = [];
const list = (...tags) =>
  (respond = (_, res) => res.end(JSON.stringify(tags.map((t) => release(t)))));
const server = http.createServer((req, res) => {
  requests.push(req);
  respond(req, res);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = `http://127.0.0.1:${server.address().port}/releases`;
// Long enough for a busy computer, where other tests start at the same time.
const check = (more) =>
  updater({ fetch, url, version: now, timeout: 5000, ...more }).check();
list("v1.0.0-alpha.10");
assert.equal(await check(), "1.0.0-alpha.10");
list(now);
assert.equal(await check(), "");
for (const bad of [
  (_, res) => res.end("<html>Sign in to this Wi-Fi</html>"),
  (_, res) => res.end(""),
  (_, res) => res.writeHead(403).end(JSON.stringify([release("v9.0.0")])),
  (_, res) => res.writeHead(302, { location: "/elsewhere" }).end(),
  (_, res) => res.end(JSON.stringify([release("v9.0.0")]) + " ".repeat(2e6)),
  // Never finishes.
  (_, res) => res.write("["),
  (_, res) => res.destroy(),
]) {
  respond = bad;
  requests = [];
  assert.equal(await check(), null);
  assert.equal(requests.length, 1, "No retry and no redirect");
}
list("v9.0.0");
requests = [];
assert.equal(await check({ online: () => false }), null);
assert.equal(await check({ url: "" }), null);
assert.equal(requests.length, 0);
const once = updater({ fetch, url, version: now });
assert.equal(await once.check(), "9.0.0");
assert.equal(await once.check(), null);
assert.equal(requests.length, 1, "Asks once a day");

// The app.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-updates-"));
const errors = [];
let app, p;
async function launch(releases = url) {
  await app?.close();
  const env = { ...process.env, USERPROFILE: tmp, HOME: tmp };
  delete env.RAY_TEST_RELEASES;
  if (releases) env.RAY_TEST_RELEASES = releases;
  requests = [];
  app = await _electron.launch({
    args: [".", "--user-data-dir=" + tmp, "--use-mock-keychain"],
    env,
  });
  await app.evaluate(({ shell }) => {
    globalThis.opened = [];
    shell.openExternal = async (url) => globalThis.opened.push(url);
  });
  p = await app.firstWindow();
  p.setDefaultTimeout(10000);
  await p.setViewportSize({ width: 1340, height: 880 });
  p.on("pageerror", (e) => errors.push(e.message));
  await p.waitForSelector("nav .active");
}
const opened = () => app.evaluate(() => globalThis.opened.splice(0));
const click = (name) => p.locator(`[data-do="${name}"]`).first().click();
const prefs = () =>
  p.evaluate(() => api.load()).then((v) => v.current?.prefs?.updates);
// Saved after the answer arrives, unless there was no answer.
const settled = async (found) => {
  for (let i = 0; i < 100; i++) {
    const kept = await prefs();
    if (found === undefined ? kept?.checked : kept?.found === found) break;
    await p.waitForTimeout(50);
  }
  await p.waitForTimeout(300);
  return prefs();
};
// Makes the next start think a day has passed.
const tomorrow = () =>
  p.evaluate(async () => {
    const { current } = await api.load();
    current.prefs.updates.checked -= 25 * 60 * 60 * 1000;
    await api.save(current);
  });
const notice = () => p.locator(".notice.update");
try {
  // Automated runs without a stand-in ask nobody.
  await launch("");
  assert.equal(await p.evaluate(() => api.updateReady()), false);
  assert.equal(await p.evaluate(() => api.updateCheck()), null);
  assert.equal(await prefs(), undefined);

  // The page opens before GitHub answers, and offline looks like any other day.
  await launch("http://127.0.0.1:1/");
  await settled();
  assert.equal(await notice().count(), 0);
  assert.equal(await p.locator("output").innerText(), "");
  await tomorrow();

  respond = (_, res) => res.end("not json");
  await launch();
  await settled();
  assert.equal(requests.length, 1);
  assert.equal(await notice().count(), 0);
  await tomorrow();

  for (const tag of ["v" + version, "v0.9.0"]) {
    list(tag);
    await launch();
    await settled("");
    assert.equal(requests.length, 1);
    assert.equal(await notice().count(), 0, tag);
    await tomorrow();
  }

  // A newer version. The link in the answer is never used.
  respond = (_, res) =>
    res.end(
      JSON.stringify([
        release("v1.0.0-alpha.10", {
          html_url: "https://evil.example/",
          name: "<img src=x>",
        }),
      ]),
    );
  await launch();
  await notice().waitFor();
  assert.match(await notice().innerText(), /RayJobPrep 1\.0\.0-alpha\.10 is/);
  assert.match(await notice().innerText(), /Export a backup/);
  const page =
    "https://github.com/RaymondRJones/rays-job-prep-pack/releases/tag/v1.0.0-alpha.10";
  await click("update:notes");
  await click("update:download");
  assert.deepEqual(await opened(), [page, page]);
  // What GitHub learns. No cookies, app version, system or identifier.
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.method + " " + request.url, "GET /releases");
  const { host, connection, ...headers } = request.headers;
  assert.equal(headers["user-agent"], "RayJobPrep");
  for (const [name, value] of Object.entries(headers)) {
    assert.match(
      name,
      /^(accept|accept-encoding|accept-language|user-agent|cache-control|pragma|sec-fetch-(site|mode|dest|user))$/,
    );
    assert.ok(!/windows|mac|electron|alpha/i.test(value), name + ": " + value);
  }
  for (const width of [1340, 400]) {
    await p.setViewportSize({ width, height: 700 });
    assert.ok(
      await p
        .locator("main")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
  }
  await p.setViewportSize({ width: 1340, height: 880 });

  // The same day, a restart shows it again without asking again.
  await launch();
  await notice().waitFor();
  await p.waitForTimeout(300);
  assert.equal(requests.length, 0);
  await click("update:dismiss");
  assert.equal(await notice().count(), 0);
  await click("backup");
  await p.getByText("Version 1.0.0-alpha.10 is available.").waitFor();
  await tomorrow();

  // Dismissed stays dismissed until something newer comes out.
  await launch();
  await settled("1.0.0-alpha.10");
  assert.equal(requests.length, 1);
  assert.equal(await notice().count(), 0);
  await tomorrow();
  list("v1.0.0-alpha.11");
  await launch();
  await notice().waitFor();

  // Turned off, nothing is asked or shown.
  await click("backup");
  await p.locator("#updates").uncheck();
  await click("close");
  assert.equal(await notice().count(), 0);
  await p.waitForTimeout(300);
  await tomorrow();
  await launch();
  await p.waitForTimeout(800);
  assert.equal(requests.length, 0);
  assert.equal(await notice().count(), 0);
  // The setting is not part of a backup.
  const backup = await p.evaluate(async () => {
    const { current } = await api.load();
    const { validateBackup } = await import("./backup.js");
    validateBackup({ real: current.real, config: current.config });
    return [current.prefs.updates.off, JSON.stringify(current.real)];
  });
  assert.equal(backup[0], true);
  assert.ok(!backup[1].includes("updates"));
  await click("backup");
  await p.locator("#updates").check();
  await settled("1.0.0-alpha.11");
  assert.equal(requests.length, 1);
  await click("close");
  await notice().waitFor();

  // Error text full of private details becomes one of a few fixed labels.
  const planted = [
    "Dana Whitfield",
    "Initech",
    "dana@initech.example",
    "C:\\Users\\Dana\\resume.pdf",
    "/Users/dana/resume.pdf",
    "sk-private-token",
    "Led the payroll rewrite",
    "+1 555 010 9999",
  ];
  const secret = planted.join(" | ");
  const clean = (text) => {
    for (const word of planted)
      assert.ok(
        !decodeURIComponent(text.replaceAll("+", " ")).includes(word) &&
          !text.includes(word),
        "Leaked " + word,
      );
  };
  const made = await p.evaluate(async (secret) => {
    const m = await import("./report.js");
    const odd = new Error(secret);
    odd.name = secret;
    const types = [
      m.appError(new TypeError(secret), ["save"]),
      m.appError(odd, ["save"]),
      m.appError(secret, ["save"]),
      m.appError({ name: secret, message: secret, stack: secret }, ["save"]),
      m.appError(null),
      m.appError(
        Error("Error invoking remote method 'save': Error: " + secret),
        ["save"],
      ),
      m.appError(
        Error("Error invoking remote method 'Initech': Error: " + secret),
        ["save"],
      ),
      m.agentError(secret),
      m.agentError("Request timed out. " + secret),
    ];
    const reports = types.map((type) =>
      m.draft({ version: "1", system: secret, agent: secret, type }),
    );
    return {
      types,
      links: reports.map((r) => m.issueLink(r.title, r.body).url),
      reports: reports.map((r) => r.title + r.body),
      systems: ["win32 10.0.26300", "win32 10.0.19045", "darwin 15.1.0"].map(
        m.systemName,
      ),
      long: m.issueLink("界".repeat(100), "x".repeat(5000)),
      links2: [secret, "1.0.0/../x", "javascript:1"].map(
        (await import("./updates.js")).releaseLink,
      ),
    };
  }, secret);
  assert.deepEqual(made.types, [
    "TypeError",
    "Unknown error",
    "Unknown error",
    "Unknown error",
    "Unknown error",
    "Error in save",
    "Error",
    "AI agent error",
    "AI agent timed out",
  ]);
  [...made.types, ...made.links, ...made.reports].forEach(clean);
  assert.deepEqual(made.systems, [
    "Windows 11 (build 26300)",
    "Windows 10 (build 19045)",
    "macOS 15.1.0",
  ]);
  assert.equal(made.long.whole, false);
  assert.ok(made.long.url.length <= 2000);
  assert.deepEqual(made.links2, ["", "", ""]);

  // The same strings in the workspace, a failed session and a thrown error.
  const id = "11111111-1111-4111-8111-111111111111";
  await p.evaluate(
    async ([secret, id]) => {
      const { current } = await api.load();
      const { day, prompt } = await import("./data.js");
      Object.assign(current.real, { resume: secret, profile: secret });
      current.real.jobs = [
        { id, date: day(), name: secret, company: secret, due: "" },
      ].map((x) => ({ ...x, status: "Applied", channel: "", notes: secret }));
      current.real.history = [
        {
          id: "22222222-2222-4222-8222-222222222222",
          index: 0,
          date: day(),
          title: secret,
          error: secret,
          config: { provider: "Codex", model: "private-model" },
          messages: prompt(0, secret, null, current.real),
        },
      ];
      await api.save(current);
    },
    [secret, id],
  );
  await launch();
  const report = async () => {
    await p.locator("dialog textarea.report").waitFor();
    const text =
      (await p.locator("dialog [name=title]").inputValue()) +
      "\n" +
      (await p.locator("dialog [name=body]").inputValue());
    clean(text);
    return text;
  };
  await click("nav:History");
  await p.locator('main [data-do^="session:"]').first().click();
  await click("report:session");
  let text = await report();
  assert.match(text, /^Problem report: AI agent error\n/);
  assert.match(text, /- AI agent: Codex\n- Error type: AI agent error$/);
  assert.ok(!text.includes("private-model"));
  await click("close");
  assert.deepEqual(errors, []);
  await p.evaluate((secret) => {
    setTimeout(() => {
      throw new RangeError(secret);
    });
  }, secret);
  await p.locator("output").getByText("Something went wrong").waitFor();
  clean(await p.locator("output").innerText());
  await p.locator("output").getByText("Report a problem").click();
  text = await report();
  assert.match(text, /- Error type: RangeError$/);
  assert.match(
    text,
    new RegExp("- App version: " + version.replaceAll(".", "\\.")),
  );
  assert.match(text, /- Operating system: (Windows|macOS) \d/);
  assert.match(await p.locator("dialog").innerText(), /Reports are public/);
  assert.equal(errors.splice(0).length, 1);

  // What is on screen, edits included, is exactly what opens.
  assert.deepEqual(await opened(), []);
  const body = "The list & the board differ.\n\n100% of the time = #1 + more";
  await p.locator("dialog [name=title]").fill("Board is empty");
  await p.locator("dialog [name=body]").fill(body);
  await p.locator("dialog button.primary").click();
  await p.locator("output").getByText("submit it there").waitFor();
  const [link, ...others] = (await opened()).map((x) => new URL(x));
  assert.deepEqual(others, []);
  assert.equal(
    link.origin + link.pathname,
    "https://github.com/RaymondRJones/rays-job-prep-pack/issues/new",
  );
  assert.deepEqual(Object.fromEntries(link.searchParams), {
    title: "Board is empty",
    body,
  });

  // A long report is copied instead. Reached from search this time.
  await p.keyboard.press("Control+k");
  await p.locator("#find").fill("report a problem");
  await p.keyboard.press("Enter");
  await report();
  await app.evaluate(({ clipboard }) => clipboard.writeText(""));
  await p.locator("dialog [name=body]").fill("Long. ".repeat(500));
  await p.locator("dialog button.primary").click();
  await p.locator("output").getByText("Paste it on GitHub").waitFor();
  assert.equal(
    await app.evaluate(({ clipboard }) => clipboard.readText()),
    "Long. ".repeat(500),
  );
  const [short] = (await opened()).map((x) => new URL(x));
  assert.deepEqual([...short.searchParams.keys()], ["title"]);

  // Security problems go to the private form, without any of the text.
  await click("backup");
  await click("report");
  await report();
  await click("report:security");
  assert.deepEqual(await opened(), [
    "https://github.com/RaymondRJones/rays-job-prep-pack/security/advisories/new",
  ]);
  assert.deepEqual(errors, []);
  console.log("Update and report tests passed");
} finally {
  await app?.close();
  server.closeAllConnections();
  server.close();
}
