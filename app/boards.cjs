// Open jobs straight from employers' public job boards. A board lists only what
// is open now, with its date and a direct link to the form. No sign-in needed.
const companies = require("./companies.json");

const day = 24 * 60 * 60 * 1000;
const sources = {
  greenhouse: {
    list: (t) => `https://boards-api.greenhouse.io/v1/boards/${t}/jobs`,
    one: (t, id) =>
      `https://boards-api.greenhouse.io/v1/boards/${t}/jobs/${id}`,
    jobs: (d, t) =>
      d.jobs.map((x) => ({
        name: x.title,
        location: x.location?.name,
        posted: x.first_published ?? x.updated_at,
        channel: `https://job-boards.greenhouse.io/${t}/jobs/${x.id}`,
      })),
  },
  ashby: {
    list: (t) =>
      `https://api.ashbyhq.com/posting-api/job-board/${t}?includeCompensation=true`,
    jobs: (d) =>
      d.jobs
        .filter((x) => x.isListed !== false)
        .map((x) => ({
          name: x.title,
          // "France" and remote means remote in France.
          location: [
            x.location,
            ...(x.secondaryLocations ?? []).map((l) => l.location),
          ]
            .filter(Boolean)
            .map((l) =>
              x.isRemote && !/remote/i.test(l) ? l + " (Remote)" : l,
            )
            .filter((l, i, all) => all.indexOf(l) === i)
            .join("; "),
          pay: x.compensation?.compensationTierSummary,
          posted: x.publishedAt,
          channel: x.jobUrl,
          description: x.descriptionPlain,
        })),
  },
  lever: {
    list: (t) => `https://api.lever.co/v0/postings/${t}?mode=json`,
    one: (t, id) => `https://api.lever.co/v0/postings/${t}/${id}`,
    jobs: (d) =>
      d.map((x) => ({
        name: x.text,
        location: x.categories?.location,
        posted: x.createdAt,
        channel: x.hostedUrl,
      })),
  },
};

// Which board a link belongs to, or null when it cannot be checked.
function parse(link) {
  const url = URL.canParse(link) ? new URL(link) : null;
  if (url?.protocol !== "https:") return null;
  const [token, ...rest] = url.pathname.split("/").filter(Boolean);
  const safe = (...list) => list.every((x) => /^[\w.-]{1,100}$/.test(x ?? ""));
  if (/^(job-boards|boards)(\.eu)?\.greenhouse\.io$/.test(url.hostname)) {
    const t = url.searchParams.get("for") ?? token,
      id = url.searchParams.get("token") ?? rest[1];
    return safe(t) && /^\d+$/.test(id ?? "")
      ? { board: "greenhouse", token: t, id }
      : null;
  }
  const board = { "jobs.ashbyhq.com": "ashby", "jobs.lever.co": "lever" }[
    url.hostname
  ];
  return board && safe(token, rest[0]) ? { board, token, id: rest[0] } : null;
}

const levels = [
  ["intern", /\b(intern|internship|co-?op)\b/i],
  ["junior", /\b(junior|jr|new grad|graduate|entry|early career|associate)\b/i],
  ["manager", /\b(manager|director|head of|vp|vice president|chief)\b/i],
  ["staff", /\b(staff|principal|distinguished|fellow|lead)\b/i],
  ["senior", /\b(senior|sr)\b/i],
];
const level = (title) => levels.find(([, p]) => p.test(title))?.[0] ?? "";
const fits = {
  intern: ["intern"],
  junior: ["junior", ""],
  "": ["", "senior", "junior"],
  senior: ["senior", ""],
  staff: ["staff", "senior"],
  manager: ["manager"],
};
const coder = /\b(engineer|developer|programmer|swe)\b/i;
// What a software title can specialize in. The first match counts.
const fields = {
  mobile: /\b(ios|android|mobile)\b/i,
  embedded: /\b(embedded|firmware|hardware|fpga|silicon|electrical)\b/i,
  security: /\b(security|threat|detection)\b/i,
  ml: /\b(machine learning|ml|ai|research|perception|data scien)/i,
  sales:
    /\b(sales|solutions?|support|customer|forward.deployed|field|implementation|partner)\b/i,
  quality: /\b(qa|test|sdet|quality)\b/i,
  mechanical:
    /\b(mechanical|motion|integration|manufacturing|process|structural|civil|network|supplier|propulsion|test operations|industrial|materials)\b/i,
  frontend: /\b(front.?end|ui|web)\b/i,
  data: /\bdata\b/i,
  backend:
    /\b(back.?end|server|api|platform|infrastructure|distributed|cloud|devops|site reliability|sre)\b/i,
};
// Tells software jobs from other engineering, such as a reliability engineer
// for rockets.
const software =
  /\b(software|back.?end|front.?end|full.?stack|platform|infrastructure|devops|cloud|site reliability|sre|swe|data|ios|android|mobile|web|api|developer|programmer|machine learning|ml|ai|security|qa|sdet)\b/i;
const near = { backend: ["data"], frontend: [], data: ["backend"] };
const field = (title) =>
  Object.keys(fields).find((name) => fields[name].test(title)) ?? "";
const small = /^(and|or|of|the|a|an|for|in|ii|iii|iv|engineer|developer)$/i;

// How well a title fits the one someone is looking for. Zero means it does not.
function score(title, want) {
  const a = level(title),
    b = level(want);
  if (!fits[b].includes(a)) return 0;
  const same = a === b ? 1 : 0;
  if (coder.test(want)) {
    if (!coder.test(title)) return 0;
    if (software.test(want) !== software.test(title)) return 0;
    const x = field(title),
      y = field(want);
    if (/full.?stack/i.test(title))
      return ["", "backend", "frontend"].includes(y) ? 3 + same : 0;
    if (x === y) return 4 + same;
    if (!x || !y)
      return !x || ["backend", "frontend"].includes(x) ? 3 + same : 0;
    return near[y]?.includes(x) ? 2 + same : 0;
  }
  const words = want
    .toLowerCase()
    .split(/[^a-z0-9+#]+/)
    .filter((w) => w && !small.test(w) && !level(w));
  const text = title.toLowerCase();
  return words.length && words.every((w) => text.includes(w)) ? 4 + same : 0;
}

const metros = [
  [
    /bay area|san francisco|silicon valley/i,
    /San Francisco|SF\b|Bay Area|San Mateo|Mountain View|Palo Alto|Menlo Park|Sunnyvale|San Jose|Redwood City|Oakland|Santa Clara|Foster City|Cupertino|Berkeley|Fremont|Burlingame/i,
  ],
  [/new york|nyc/i, /New York|NYC|Brooklyn|Manhattan/i],
  [/seattle/i, /Seattle|Bellevue|Redmond|Kirkland/i],
  [/los angeles/i, /Los Angeles|Santa Monica|Culver City|Hawthorne|Irvine/i],
  [/boston/i, /Boston|Cambridge, MA|Somerville, MA/i],
];
const states =
  "AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY";
const america = new RegExp(
  `\\bUnited States\\b|\\bUSA?\\b|\\bU\\.S\\.|, (${states})\\b|San Francisco|New York|Seattle|Los Angeles|Chicago|Boston|Austin|Denver|Atlanta|Bay Area|Mountain View|Palo Alto`,
);
// "Remote" alone is open to anyone. "Remote - Mexico" is not.
const remote = (one) =>
  /\bremote\b/i.test(one) &&
  (america.test(one) || !one.replace(/remote|first|only|[^a-z]/gi, ""));
function inPlace(location, where) {
  const spots = String(location ?? "")
    .split(/[;|•]|\bor\b/)
    .map((x) => x.trim())
    .filter(Boolean);
  const wants = where
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean);
  return (wants.length ? wants : ["united states", "remote"]).some((want) => {
    if (/remote/i.test(want)) return spots.some(remote);
    if (/^(united states|usa?|us)$/i.test(want))
      return spots.some((x) => america.test(x));
    const metro = metros.find(([name]) => name.test(want));
    return spots.some((x) =>
      metro ? metro[1].test(x) : x.toLowerCase().includes(want.toLowerCase()),
    );
  });
}

const text = (v, max) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
function date(v) {
  const time = new Date(v ?? NaN);
  return isNaN(time) ? "" : time.toISOString().slice(0, 10);
}
const plain = (html) =>
  String(html ?? "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<(br|\/p|\/h\d|\/ul|\/div)[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim()
    .slice(0, 12000);

// The best fits, newest first within each group. Older ones only fill a gap.
function choose(all, { title, where = "" }, now = Date.now()) {
  const seen = new Set(),
    list = [];
  for (const x of all) {
    const fit = score(x.name ?? "", title);
    if (!fit || !inPlace(x.location, where)) continue;
    const at = new Date(x.posted ?? NaN).getTime(),
      age = isNaN(at) ? 999 : Math.max(0, (now - at) / day);
    list.push({ x, fit, age });
  }
  list.sort((a, b) => b.fit * 7 - b.age - (a.fit * 7 - a.age));
  const fresh = list.filter((r) => r.age <= 30);
  return (fresh.length < 15 ? list.filter((r) => r.age <= 60) : fresh)
    .filter(({ x }) => {
      // The same job is often listed once per country or office.
      const key = (x.company + "|" + x.name).toLowerCase().replace(/\W+/g, "");
      return !seen.has(key) && seen.add(key);
    })
    .slice(0, 60)
    .map(({ x }) => ({
      name: text(x.name, 300),
      company: x.company,
      location: text(x.location, 300),
      pay: text(x.pay, 200),
      posted: date(x.posted),
      channel: x.channel,
    }));
}

function boards({ fetch, base = "", off = false }) {
  let cache = null;
  async function get(url, limit = 40000000) {
    // Tests name a stand-in, so they never reach a real board.
    const at = base ? base + "/" + url.replace("https://", "") : url;
    const res = await fetch(at, {
      credentials: "omit",
      signal: AbortSignal.timeout(20000),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw Error("Status " + res.status);
    const body = await res.text();
    if (body.length > limit) throw Error("Too large");
    return JSON.parse(body);
  }
  async function everything() {
    if (cache && Date.now() - cache.at < 30 * 60000) return cache;
    const jobs = [],
      queue = [...companies];
    let reached = 0;
    await Promise.all(
      Array.from({ length: 12 }, async () => {
        for (let next; (next = queue.shift());) {
          const [company, board, token] = next;
          try {
            const d = await get(sources[board].list(token));
            if (!d) continue;
            for (const { description, ...x } of sources[board].jobs(d, token))
              jobs.push({ ...x, company });
            reached++;
          } catch {
            // One board that is down should not hide the others.
          }
        }
      }),
    );
    if (!reached)
      throw Error("No job board answered. Check your internet connection.");
    return (cache = { at: Date.now(), jobs, reached });
  }
  return {
    async search(want) {
      const title = text(want?.title, 200);
      if (!title) return { error: "Add the job title you are looking for." };
      if (off) return { list: [], checked: 0, companies: 0 };
      try {
        const { jobs, reached } = await everything();
        return {
          list: choose(jobs, { title, where: text(want.where, 200) }),
          checked: jobs.length,
          companies: reached,
        };
      } catch (e) {
        return { error: e.message };
      }
    },
    // open is null when the link is not on a board this can ask.
    async look(link) {
      const at = parse(link);
      if (!at || off) return { open: null };
      const { board, token, id } = at;
      try {
        if (board === "ashby") {
          const d = await get(sources.ashby.list(token));
          const x =
            d && sources.ashby.jobs(d).find((x) => x.channel?.includes(id));
          return x
            ? {
                open: true,
                posted: date(x.posted),
                description: plain(x.description),
              }
            : { open: false };
        }
        const x = await get(sources[board].one(token, id));
        if (!x) return { open: false };
        return {
          open: true,
          posted: date(x.first_published ?? x.updated_at ?? x.createdAt),
          description: plain(x.content ?? x.descriptionPlain),
        };
      } catch {
        return { open: null };
      }
    },
  };
}
module.exports = { boards, choose, inPlace, parse, score };
