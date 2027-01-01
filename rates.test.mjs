// How applications were made, and which ways of applying get answers.
import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-rates-"));
const file = path.join(tmp, "workspace.json");
const uuid = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const ago = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((v) => String(v).padStart(2, "0"))
    .join("-");
};
const record = (n, status, extra = {}) => ({
  ...{ id: uuid(n), name: "Role " + n, company: "Firm " + n, status },
  ...{ date: ago(30), due: "", next: "", notes: "", channel: "" },
  ...extra,
});
const errors = [];
let app, p;
const launch = async () => {
  app = await _electron.launch({
    args: [".", "--user-data-dir=" + tmp, "--use-mock-keychain"],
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
const open = async (jobs, people = [], drafts = {}) => {
  await app?.close();
  fs.rmSync(path.join(tmp, "workspace.previous.json"), { force: true });
  const real = { jobs, people, drafts, history: [] };
  Object.assign(real, { resume: "", profile: "", target: "" });
  fs.writeFileSync(
    file,
    JSON.stringify({ config: { provider: "", model: "" }, real }),
  );
  await launch();
};
const click = (s) => p.locator(`[data-do="${s}"]`).first().click();
const real = () => p.evaluate(() => api.load().then((v) => v.current.real));
const job = async (n) => (await real()).jobs.find((x) => x.id === uuid(n));
const text = (s) => p.locator(s).innerText();
const valid = (v) =>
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
    v,
  );
try {
  // An older workspace, with nothing recorded.
  await open(
    [
      record(1, "Applied", { channel: "https://www.linkedin.com/jobs/view/1" }),
      record(2, "Interview"),
      record(3, "Rejected"),
      record(4, "Saved", { channel: "https://boards.greenhouse.io/firm/4" }),
      record(5, "Screening", { date: ago(3), reached: "Screening" }),
    ],
    [
      record(9, "Replied", {
        ...{ job: uuid(2), date: ago(40), name: "Kim" },
        notes: "Recruiter for platform teams",
      }),
    ],
  );
  const rules = (name, ...args) =>
    p.evaluate(
      ([name, args]) => import("./rates.js").then((m) => m[name](...args)),
      [name, args],
    );

  // Suggestions follow the evidence, and stay quiet without any.
  const at = (channel, extra) =>
    record(1, "Applied", { company: "Acme", channel, ...extra });
  const person = (extra) =>
    record(9, "Replied", {
      ...{ job: uuid(1), date: ago(40), name: "Kim", ...extra },
    });
  const said = (note) => ({ log: [{ at: ago(30), note }] });
  const board = "https://uk.indeed.com/viewjob?jk=1";
  for (const [x, people, way] of [
    [at(""), [], null],
    [at("not a link"), [], null],
    [at("https://example.com/1"), [], null],
    [at("https://notlinkedin.com/1"), [], null],
    [at("linkedin.com/jobs/1"), [], "Job board"],
    [at(board), [], "Job board"],
    [at("https://careers.acme.com/1"), [], "Company site"],
    [at("https://acme.wd5.myworkdayjobs.com/1"), [], "Company site"],
    [at("https://simplify.jobs/p/1"), [], "Simplify"],
    // A person who helped says more than where the posting was.
    [at(board), [person({ notes: "Technical recruiter" })], "Recruiter"],
    [at(board), [person({ notes: "Offered a referral" })], "Referral"],
    [at(board), [person()], ""],
    [at(board), [person({ notes: "Recruiter, got a referral" })], ""],
    // Not if they never answered, came later or belong to another role.
    [at(board), [person({ status: "Sent" })], "Job board"],
    [at(board), [person({ date: ago(5) })], "Job board"],
    [at(board), [person({ job: uuid(7) })], "Job board"],
    [
      at(board),
      [
        person({
          ...{ date: ago(5), notes: "Recruiter" },
          log: [{ at: ago(40), status: "Sent" }],
        }),
      ],
      "Recruiter",
    ],
    [at("", said("Dana referred me")), [], "Referral"],
    [at("", said("Imported from Simplify.")), [], "Simplify"],
    [at("", said("Matched by Simplify. Fits")), [], "Simplify"],
    [at("", { simplify: "j1", runUrl: "https://x.com" }), [], "Simplify"],
    // Autopilot could have sent this one, but there is no sign that it did.
    [at("", { simplify: "j1" }), [], null],
  ])
    assert.equal(
      (await rules("suggest", x, people))?.way ?? null,
      way,
      JSON.stringify([x.channel, x.log, people]),
    );

  // Counting. Each application is counted, too recent or unclear, never two.
  const group = (via, n, hits, extra = {}) =>
    Array.from({ length: n }, (_, i) =>
      record(0, i < hits ? "Interview" : "Applied", { via, ...extra }),
    );
  const count = (jobs) => rules("applications", jobs);
  const advise = async (jobs, people = []) =>
    (
      await rules(
        "advise",
        await rules("applications", jobs),
        await rules("outreach", people),
      )
    )?.text ?? null;
  assert.deepEqual(await count([]), []);
  assert.equal(await advise([]), null);
  assert.deepEqual(
    await count([
      record(1, "Applied", { via: "Referral", date: ago(14) }),
      record(1, "Applied", { via: "Referral", date: ago(13) }),
      // A quick answer does not count before the slow ones can.
      record(1, "Interview", { via: "Referral", date: ago(2) }),
      record(1, "Rejected", { via: "Referral" }),
      record(1, "Rejected", { via: "Referral", reached: "Interview" }),
      record(1, "Withdrawn", { via: "Referral", reached: "Applied" }),
      record(1, "Saved", { via: "Referral" }),
      record(1, "Dismissed", { via: "Referral", reached: "Saved" }),
      record(1, "Offer", { via: "Something else" }),
    ]),
    [
      {
        ...{ way: "Referral", n: 3, recent: 2, unknown: 1 },
        ...{ screening: 1, interview: 1 },
      },
      { way: "", n: 1, recent: 0, unknown: 0, screening: 1, interview: 1 },
    ],
  );
  // Tiny and uneven groups never get a winner, however large the gap.
  assert.equal(
    await advise([...group("Referral", 3, 3), ...group("Job board", 4, 0)]),
    null,
  );
  assert.equal(
    await advise([...group("Referral", 19, 19), ...group("Job board", 400, 0)]),
    null,
  );
  // Large enough, but the gap could be chance.
  assert.equal(
    await advise([...group("Referral", 20, 6), ...group("Job board", 40, 4)]),
    null,
  );
  assert.equal(
    await advise([...group("Referral", 20, 0), ...group("Job board", 40, 0)]),
    null,
  );
  assert.equal(
    await advise([
      ...group("Referral", 20, 10),
      ...group("Recruiter", 20, 9),
      ...group("Job board", 300, 6),
      ...group("Other", 300, 0),
      ...group("", 300, 0),
    ]),
    "Applications through a referral reached an interview more often (10 of 20) than through a job board (6 of 300), so consider asking more people for a referral.",
  );
  // Mixed groups are never the winner either.
  assert.equal(
    await advise([...group("Other", 50, 50), ...group("Job board", 50, 0)]),
    null,
  );
  // Screenings are used when interviews do not differ enough.
  assert.match(
    await advise([
      ...group("Recruiter", 20, 12).map((x) => ({
        ...x,
        status: x.status === "Interview" ? "Screening" : x.status,
      })),
      ...group("Company site", 40, 2),
    ]),
    /a recruiter reached a screening more often \(12 of 20\)/,
  );
  // Closed roles without a stage can hide the answer, so they count against it.
  const lost = (via, n) =>
    Array.from({ length: n }, () => record(0, "Rejected", { via }));
  const clear = [...group("Referral", 20, 10), ...group("Job board", 60, 3)];
  assert.ok(await advise(clear));
  assert.equal(await advise([...clear, ...lost("Referral", 40)]), null);
  assert.equal(await advise([...clear, ...lost("Job board", 40)]), null);

  // Outreach follows the same rules.
  const wrote = (channel, n, hits) =>
    Array.from({ length: n }, (_, i) =>
      record(0, i < hits ? "Replied" : "Sent", { channel }),
    );
  assert.deepEqual(
    await rules("outreach", [
      record(1, "Sent", { channel: "https://www.linkedin.com/in/kim" }),
      record(1, "Meeting", { channel: "LinkedIn" }),
      record(1, "Draft", { channel: "LinkedIn" }),
      record(1, "Closed", { channel: "kim@example.com" }),
      record(1, "Closed", {
        channel: "kim@example.com",
        log: [
          { at: ago(40), status: "Sent" },
          { at: ago(35), status: "Replied" },
          { at: ago(30), status: "Closed" },
        ],
      }),
      // A follow-up moves the date. The first message is what counts.
      record(1, "Sent", {
        ...{ channel: "555 0100", date: ago(1) },
        log: [{ at: ago(30), status: "Sent" }],
      }),
      record(1, "Sent", { date: ago(1) }),
    ]),
    [
      { way: "LinkedIn", n: 2, recent: 0, unknown: 0, replied: 1 },
      { way: "Email", n: 1, recent: 0, unknown: 1, replied: 1 },
      { way: "Other", n: 1, recent: 0, unknown: 0, replied: 0 },
      { way: "", n: 0, recent: 1, unknown: 0, replied: 0 },
    ],
  );
  assert.match(
    await advise(
      [],
      [...wrote("a@b.com", 20, 12), ...wrote("LinkedIn", 60, 3)],
    ),
    /^People you contacted through email replied more often \(12 of 20\) than through LinkedIn \(3 of 60\)/,
  );

  // The page says what is missing and invents nothing.
  await click("nav:Response rates");
  const shown = await text("main");
  assert.match(shown, /Too early to compare/);
  assert.match(
    shown,
    /Not recorded\s+1 too recent, 1 unclear\s+1 of 2\s+1 of 2/,
  );
  assert.match(shown, /1 application from the last 14 days/);
  assert.match(shown, /1 closed role with no record of how far it got/);
  assert.doesNotMatch(shown, /%/);
  assert.match(shown, /not proof/);
  assert.ok((await real()).jobs.every((x) => !("via" in x)));

  // Older records are filled in together, after a look, and Undo works.
  await click("rates-review");
  const pick = (n) => p.locator(`[name="way:${uuid(n)}"]`);
  assert.equal(await pick(1).inputValue(), "Job board");
  assert.equal(await pick(2).inputValue(), "Recruiter");
  assert.equal(await pick(3).inputValue(), "");
  assert.equal(await pick(4).count(), 0);
  await pick(1).selectOption("Referral");
  await p.locator("dialog .primary").click();
  await p.getByText("Recorded for 2 applications").waitFor();
  assert.equal((await job(1)).via, "Referral");
  assert.equal((await job(2)).via, "Recruiter");
  assert.ok(!("via" in (await job(3))));
  await click("undo");
  assert.ok((await real()).jobs.every((x) => !("via" in x)));

  // One at a time from the details, also with Undo.
  await click("nav:Applications");
  await p.locator(`#rows [data-do="show:jobs:${uuid(1)}"] b`).click();
  assert.match(await text("#pane .facts"), /Applied through\s+Not recorded/);
  await click("rates-use:" + uuid(1));
  assert.match(await text("#pane .facts"), /Applied through\s+Job board/);
  assert.equal(await p.locator('#pane [data-do^="rates-use"]').count(), 0);
  await click("undo");
  assert.ok(!("via" in (await job(1))));

  // The form keeps an unsaved choice, and hides the field for saved roles.
  await p.locator('#pane [data-do^="edit:"]').click();
  await click("rates-fill:Job board");
  assert.equal(await p.locator("[name=via]").inputValue(), "Job board");
  await p.keyboard.press("Escape");
  await p.getByText("Draft kept").waitFor();
  const draft = `record:jobs:${uuid(1)}:via`;
  // Typing is saved after a short pause.
  for (let i = 0; i < 50 && !(await real()).drafts[draft]; i++)
    await p.waitForTimeout(50);
  assert.equal((await real()).drafts[draft], "Job board");
  assert.equal(await valid(await real()), true);
  await app.close();
  await launch();
  await click("nav:Applications");
  await p.locator(`#rows [data-do="show:jobs:${uuid(1)}"] b`).click();
  await p.locator('#pane [data-do^="edit:"]').click();
  assert.equal(await p.locator("[name=via]").inputValue(), "Job board");
  await p.locator("[name=status]").selectOption("Saved");
  assert.equal(await p.locator("[name=via]").isVisible(), false);
  await p.locator("[name=status]").selectOption("Applied");
  await p.locator("[name=via]").selectOption("Other");
  await p.locator("dialog .primary").click();
  assert.equal((await job(1)).via, "Other");
  // The suggestion follows the link while it is typed.
  await click("edit:jobs");
  await p.locator("[name=status]").selectOption("Applied");
  await p.locator("[name=channel]").fill("https://jobs.lever.co/acme/1");
  await p.locator(".via").getByText("jobs.lever.co").waitFor();
  // The same posting is still found, whatever way is recorded.
  await p.locator("[name=via]").selectOption("Referral");
  await p
    .locator("[name=channel]")
    .fill("https://linkedin.com/jobs/view/1?trk=mail");
  await p.getByText("You may already have this").waitFor();
  await click("discard:jobs:");
  await click("close");

  // Backups with and without the field restore. Anything else is refused.
  const whole = await real();
  assert.equal(await valid(whole), true);
  for (const damage of [
    (v) => (v.jobs[0].via = "Carrier pigeon"),
    (v) => (v.jobs[0].via = 1),
    (v) => (v.people[0].via = "Referral"),
    (v) => (v.drafts[draft] = "Carrier pigeon"),
    (v) => (v.drafts[draft.replace("jobs", "people")] = "Referral"),
  ]) {
    const broken = structuredClone(whole);
    damage(broken);
    assert.equal(await valid(broken), false, String(damage));
  }

  // Saying yes to "Did you submit?" is the best moment to ask how.
  await open([
    record(4, "Saved", {
      ...{ channel: "https://boards.greenhouse.io/firm/4", opened: ago(0) },
      reached: "Saved",
    }),
  ]);
  await click("submitted:" + uuid(4));
  await click("rates-fill:Company site");
  await p.locator("dialog .primary").click();
  await p.getByText("moved to Applied").waitFor();
  assert.equal((await job(4)).via, "Company site");
  await click("undo");
  assert.equal((await job(4)).status, "Saved");
  assert.ok(!("via" in (await job(4))));

  // Several hundred records stay quick and fit a narrow window.
  let n = 100;
  const many = [
    ...group("Referral", 60, 30),
    ...group("Job board", 500, 10),
    ...group("", 240, 2, { channel: "https://www.linkedin.com/jobs/view/1" }),
  ].map((x) => ({ ...x, id: uuid(n++), name: "Role " + n, company: "F" + n }));
  const contacts = wrote("LinkedIn", 300, 30).map((x) => ({
    ...x,
    id: uuid(n++),
    job: many[n % 800].id,
  }));
  await open(many, contacts);
  const began = Date.now();
  await click("nav:Response rates");
  await p.getByText("Applications through a referral").waitFor();
  assert.match(await text(".rates >> nth=0"), /30 of 60\s*50%/);
  assert.ok(Date.now() - began < 2000);
  await click("rates-review");
  assert.equal(await p.locator("dialog .way").count(), 50);
  await p.getByText("190 more after these").waitFor();
  await p.locator("dialog .primary").click();
  await p.getByText("190 applications do not say").waitFor();
  await p.setViewportSize({ width: 400, height: 700 });
  for (const s of ["main", ".rates"])
    assert.ok(
      await p
        .locator(s)
        .first()
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
      s + " scrolls sideways",
    );
  await click("nav:Overview");
  await p.locator('main [data-do="nav:Response rates"]').click();
  await click("edit:people");
  await p.locator("dialog [name=name]").waitFor();

  // An empty workspace has no way in from Overview and no numbers.
  await open([]);
  assert.equal(await p.locator('main [data-do^="nav:Response"]').count(), 0);
  await p.keyboard.press("Control+k");
  await p.locator("#find").fill("response rates");
  await p.keyboard.press("Enter");
  await p.getByText("Nothing to compare yet").waitFor();
  assert.deepEqual(errors, []);
  console.log("Response rate tests passed");
} finally {
  await app?.close();
}
