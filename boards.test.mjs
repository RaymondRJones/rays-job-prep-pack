// Which jobs from employers' boards fit, and whether a link is still open.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { boards, choose, inPlace, parse, score } = createRequire(
  import.meta.url,
)("./app/boards.cjs");

const want = "Senior Backend Engineer";
for (const title of [
  "Senior Backend Engineer, GraphQL",
  "Sr. Back End Engineer",
  "Senior Software Engineer",
  "Senior Software Engineer, Platform",
  "Senior Full Stack Engineer",
  "Software Engineer, Infrastructure",
])
  assert.ok(score(title, want) > 0, title);
for (const title of [
  "Staff Backend Engineer",
  "Backend Engineering Manager",
  "Software Engineer Intern",
  "Senior iOS Engineer",
  "Senior Frontend Engineer",
  "Senior Sales Engineer",
  "Senior Firmware Engineer",
  "Senior Machine Learning Engineer",
  "Senior Mechanical Engineer",
  "Sr. Storage Reliability Engineer",
  "Sr. Water Treatment Engineer",
  "Senior Business Systems Engineer",
  "Senior Forward-Deployed Engineer",
  "Senior Product Designer",
])
  assert.equal(score(title, want), 0, title);
assert.ok(
  score("Senior Backend Engineer", want) > score("Backend Engineer", want),
);
assert.ok(score("Senior Product Designer", "Product Designer") > 0);
assert.equal(score("Senior Graphic Designer", "Product Designer"), 0);
assert.ok(score("Senior iOS Engineer", "iOS Engineer") > 0);
assert.ok(score("Mechanical Engineer II", "Mechanical Engineer") > 0);
assert.equal(score("Software Engineer", "Mechanical Engineer"), 0);

for (const [location, where, yes] of [
  ["San Mateo, CA, United States", "", true],
  ["Remote", "", true],
  ["Remote - USA", "", true],
  ["Remote - Mexico", "", false],
  ["Berlin (Remote)", "", false],
  ["San Francisco (Remote)", "remote", true],
  ["London, UK", "", false],
  ["Toronto, Canada", "", false],
  ["Foster City, CA", "San Francisco Bay Area", true],
  ["New York, NY", "San Francisco Bay Area", false],
  ["New York, NY; Remote US", "Remote in USA, San Francisco Bay Area", true],
  ["London, UK", "London", true],
])
  assert.equal(inPlace(location, where), yes, location + " | " + where);

for (const [link, found] of [
  ["https://job-boards.greenhouse.io/acme/jobs/123", "greenhouse acme 123"],
  [
    "https://boards.greenhouse.io/embed/job_app?for=acme&token=5",
    "greenhouse acme 5",
  ],
  ["https://jobs.lever.co/acme/ab-12/apply", "lever acme ab-12"],
  ["https://jobs.ashbyhq.com/acme/ab-12", "ashby acme ab-12"],
  ["https://example.com/acme/jobs/1", ""],
  ["http://job-boards.greenhouse.io/acme/jobs/1", ""],
  ["https://job-boards.greenhouse.io/../jobs/x", ""],
])
  assert.equal(Object.values(parse(link) ?? {}).join(" "), found, link);

const now = Date.parse("2027-01-31");
const job = (name, days, more = {}) => ({
  ...{
    name,
    company: "Acme",
    location: "Remote",
    channel: "https://x/" + name,
  },
  ...{ posted: new Date(now - days * 864e5).toISOString() },
  ...more,
});
const names = (list) => list.map((x) => x.name);
// Old ones never show, and one job in two offices shows once.
assert.deepEqual(
  names(
    choose(
      [
        job("Senior Backend Engineer", 200),
        job("Senior Backend Engineer, A", 20),
        job("Senior Backend Engineer, B", 2),
        job("Senior Backend Engineer, B", 2, { location: "Austin, TX" }),
        job("Senior Backend Engineer, C", 45),
      ],
      { title: want },
      now,
    ),
  ),
  ["B", "A", "C"].map((x) => "Senior Backend Engineer, " + x),
);
const many = Array.from({ length: 80 }, (_, i) =>
  job("Senior Backend Engineer " + i, i % 29),
);
many.push(job("Senior Backend Engineer old", 45));
const shown = choose(many, { title: want }, now);
assert.equal(shown.length, 60);
assert.ok(!names(shown).includes("Senior Backend Engineer old"));

const reply = (status, body) => ({
  ...{ status, ok: status === 200 },
  text: async () => JSON.stringify(body),
});
let asked = [];
const site = boards({
  fetch: async (url) => {
    asked.push(url);
    if (/lever/.test(url)) throw Error("down");
    if (/ashby/.test(url)) return reply(200, { jobs: [] });
    if (/\/jobs\/1$/.test(url)) return reply(404);
    if (/\/jobs\/2$/.test(url))
      return reply(200, {
        first_published: "2027-01-02T00:00:00Z",
        content:
          "&lt;p&gt;Run it&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Go&lt;/li&gt;&lt;/ul&gt;",
      });
    return reply(200, {
      jobs: [
        {
          ...{ id: 7, title: want, first_published: new Date().toISOString() },
          location: { name: "Remote" },
        },
      ],
    });
  },
});
const found = await site.search({ title: want });
assert.ok(found.list.length > 1 && found.companies > 50);
assert.match(
  found.list[0].channel,
  /^https:\/\/job-boards\.greenhouse\.io\/.+\/jobs\/7$/,
);
const before = asked.length;
await site.search({ title: "Product Designer" });
assert.equal(asked.length, before, "The boards are read once for a while");
assert.ok((await site.search({ title: "" })).error);
const link = (id) => "https://job-boards.greenhouse.io/acme/jobs/" + id;
assert.deepEqual(await site.look(link(1)), { open: false });
assert.deepEqual(await site.look(link(2)), {
  ...{ open: true, posted: "2027-01-02", description: "Run it\n- Go" },
});
assert.deepEqual(await site.look("https://jobs.lever.co/acme/x1"), {
  open: null,
});
assert.deepEqual(await site.look("http://127.0.0.1/jobs"), { open: null });
console.log("Job board tests passed");
