// How applications were made, and which ways of applying get answers.
// The rules come first and never touch the page. Nothing is sent anywhere.
import { ways } from "./data.js";
import { applied, closed, daysSince, linkKey, reached } from "./records.js";
import { ownSite } from "./research.js";

// Anything newer may still get an answer. Overview calls records quiet after
// the same two weeks.
export const wait = 14;
// A percentage of fewer says nothing, and a comparison needs more than that.
export const few = 10;
export const enough = 20;

// Suggestions. They come with a reason, and nobody's record changes by itself.
const boards =
  /(^|\.)(linkedin|indeed|glassdoor|ziprecruiter|monster|dice|wellfound|builtin|simplyhired|joinhandshake|workatastartup|welcometothejungle|weworkremotely|remoteok|otta|hired)\.(com|co|io|co\.\w\w|\w\w)$|^news\.ycombinator\.com$/;
const forms =
  /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|myworkdaysite\.com|smartrecruiters\.com|icims\.com|bamboohr\.com|jobvite\.com|workable\.com|recruitee\.com|breezy\.hr|teamtailor\.com|personio\.(com|de)|applytojob\.com|taleo\.net)$/;
const first = (x) =>
  [x.date, ...(x.log ?? []).filter((e) => e.status === "Sent").map((e) => e.at)]
    .sort()
    .at(0);
// A closed conversation only counts as answered if its history says so.
const answered = (x) =>
  ["Replied", "Meeting"].includes(x.status) ||
  (closed.includes(x.status) &&
    !!x.log?.some((e) => ["Replied", "Meeting"].includes(e.status)));
// Gives { way, why }, or null. An empty way means only the person can tell.
export function suggest(x, people = []) {
  // Someone who never answered, or was met later, is not how it was made.
  const helped = people.filter(
    (p) => p.job && p.job === x.id && answered(p) && first(p) <= x.date,
  );
  if (helped.length) {
    const text = helped
      .map((p) => [p.name, p.channel, p.notes].join(" "))
      .join(" ");
    const referral = /\breferr(al|ed)\b/i.test(text),
      recruiter = /\b(recruit|talent|sourcer|headhunt)/i.test(text);
    return {
      way: referral === recruiter ? "" : referral ? "Referral" : "Recruiter",
      why: `${helped[0].name} replied before you applied`,
    };
  }
  const notes = (x.log ?? []).map((e) => e.note ?? "");
  if (notes.some((text) => /\breferred (me|by)\b/i.test(text)))
    return { way: "Referral", why: "your timeline mentions a referral" };
  // The Apply page keeps the job's Simplify ID and link once Autopilot ran.
  if (x.simplify && x.runUrl)
    return { way: "Simplify", why: "Simplify Autopilot sent it" };
  if (notes.some((text) => text.startsWith("Imported from Simplify.")))
    return { way: "Simplify", why: "it came from your Simplify tracker" };
  if (notes.some((text) => text.startsWith("Matched by Simplify.")))
    return { way: "Simplify", why: "it was one of your Simplify matches" };
  const host = linkKey(x.channel).split(/[/?#]/)[0],
    why = "the job link is on " + host;
  return !host
    ? null
    : ownSite(host, x.company ?? "") || forms.test(host)
      ? { way: "Company site", why }
      : boards.test(host)
        ? { way: "Job board", why }
        : /(^|\.)simplify\.jobs$/.test(host)
          ? { way: "Simplify", why }
          : null;
}

// Every record lands in exactly one of: n, recent or unknown. Recent ones are
// left out even when they were answered. Counting only the quick answers
// would make new applications look better than they are.
function tally(names, list, name, since, unknown, marks) {
  const rows = [...names, ""].map((way) => ({
    ...{ way, n: 0, recent: 0, unknown: 0 },
    ...Object.fromEntries(Object.keys(marks).map((mark) => [mark, 0])),
  }));
  for (const x of list) {
    const row = rows.find((r) => r.way === name(x)) ?? rows.at(-1);
    if (daysSince(since(x)) < wait) row.recent++;
    else if (unknown(x)) row.unknown++;
    else {
      row.n++;
      for (const mark in marks) if (marks[mark](x)) row[mark]++;
    }
  }
  return rows.filter((r) => r.n + r.recent + r.unknown);
}
export const applications = (jobs) =>
  tally(
    ways,
    jobs.filter(applied),
    (x) => x.via ?? "",
    (x) => x.date,
    // Closed before this app kept the furthest stage, or added as closed.
    (x) => closed.includes(x.status) && !x.reached,
    {
      screening: (x) => reached(x, "Screening"),
      interview: (x) => reached(x, "Interview"),
    },
  );
const channel = (x) => {
  const text = x.channel ?? "";
  return /linkedin/i.test(text)
    ? "LinkedIn"
    : /\S@\S/.test(text)
      ? "Email"
      : text.trim()
        ? "Other"
        : "";
};
export const outreach = (people) =>
  tally(
    ["LinkedIn", "Email", "Other"],
    people.filter((x) => x.status !== "Draft"),
    channel,
    first,
    (x) =>
      closed.includes(x.status) &&
      !answered(x) &&
      !x.log?.some((e) => e.status === "Sent"),
    { replied: answered },
  );
export const total = (rows) =>
  rows.reduce(
    (sum, row) => {
      for (const name in row) if (name !== "way") sum[name] += row[name];
      return sum;
    },
    Object.fromEntries(Object.keys(rows[0]).map((name) => [name, 0])),
  );

// The range a true rate could plausibly be in (95% Wilson score interval).
function range(hits, n) {
  const z = 1.96,
    p = hits / n,
    mid = p + (z * z) / (2 * n),
    off = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)),
    all = 1 + (z * z) / n;
  return [(mid - off) / all, (mid + off) / all];
}
// Ways that can be compared at all. "Other" and "Not recorded" are mixtures.
export const comparable = (rows) =>
  rows.filter((r) => r.way && r.way !== "Other" && r.n >= enough);
// The way with the highest rate and the ones it clearly beats, or null. The
// ranges must not overlap, even if every closed role with an unknown stage
// turned out to speak against the difference.
export function leader(rows, mark) {
  const [top, ...rest] = comparable(rows).sort(
    (a, b) => b[mark] / b.n - a[mark] / a.n,
  );
  if (!top) return null;
  const [low] = range(top[mark], top.n + top.unknown);
  const behind = rest.filter(
    (r) => low > range(r[mark] + r.unknown, r.n + r.unknown)[1],
  );
  return behind.length ? { top, behind } : null;
}

// How each way reads in a sentence, and what the app can do about it.
const advice = {
  Referral: [
    "a referral",
    "asking more people for a referral",
    "edit:people",
    "Add contact",
  ],
  Recruiter: [
    "a recruiter",
    "writing to more recruiters",
    "agent:3",
    "Draft a message",
  ],
  "Company site": [
    "a company site",
    "looking for more roles there",
    "agent:8",
    "Find roles",
  ],
  "Job board": [
    "a job board",
    "looking for more roles there",
    "agent:8",
    "Find roles",
  ],
  Simplify: [
    "Simplify",
    "applying to more of your matches",
    "nav:Apply",
    "Open Apply",
  ],
  LinkedIn: ["LinkedIn", "writing there first", "agent:3", "Draft a message"],
  Email: ["email", "writing there first", "agent:3", "Draft a message"],
};
// One sentence at most. Interviews matter more than screenings.
export function advise(jobs, people) {
  for (const [rows, mark, start] of [
    [jobs, "interview", "Applications through % reached an interview"],
    [jobs, "screening", "Applications through % reached a screening"],
    [people, "replied", "People you contacted through % replied"],
  ]) {
    const found = leader(rows, mark);
    if (!found) continue;
    const { top, behind } = found,
      [name, next, action, label] = advice[top.way],
      score = (r) => `${r[mark]} of ${r.n}`;
    return {
      text: `${start.replace("%", name)} more often (${score(top)}) than through ${behind.map((r) => `${advice[r.way][0]} (${score(r)})`).join(" or ")}, so consider ${next}.`,
      action,
      label,
    };
  }
  return null;
}

const plural = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);
const batch = 50;

export function createRates(ui) {
  const { esc, icon, btn, ago } = ui;
  const unrecorded = () => ui.data().jobs.filter((x) => applied(x) && !x.via);
  const because = (s) =>
    s.way
      ? `Suggested: ${s.way}, because ${esc(s.why)}.`
      : `${esc(s.why)}. Was it a referral or a recruiter?`;
  const menu = (name, value, none = "Not recorded") =>
    `<select name="${name}"><option value="">${none}</option>${ways.map((way) => `<option ${way === value ? "selected" : ""}>${way}</option>`).join("")}</select>`;

  // In forms. The suggestion sits below the field until someone takes it.
  const hint = (x) => {
    const s = !x.via && suggest(x, ui.data().people);
    return s
      ? `${because(s)} ${s.way ? btn("rates-fill:" + s.way, "Use " + s.way, "", "link") : ""}`
      : "";
  };
  const field = (x) =>
    `<div class="via" data-id="${x.id ?? ""}"><label>How you applied (optional)${menu("via", x.via)}</label><p class="hint">${hint(x)}</p></div>`;
  function refresh(form) {
    const box = form.querySelector(".via");
    if (!box) return;
    const typed = Object.fromEntries(new FormData(form)),
      record = ui.data().jobs.find((x) => x.id === box.dataset.id);
    box.hidden = ["Saved", "Dismissed"].includes(typed.status);
    box.querySelector(".hint").innerHTML = hint({ ...record, ...typed });
  }
  document.addEventListener("input", (e) => {
    if (["via", "channel", "company", "date"].includes(e.target.name))
      if (e.target.form) refresh(e.target.form);
  });
  // In the details of a record.
  function note(x) {
    const s = applied(x) && !x.via && suggest(x, ui.data().people);
    return s
      ? `<p class="hint">How did you apply? ${because(s)} ${s.way ? btn("rates-use:" + x.id, "Use " + s.way, "", "link") : ""}</p>`
      : "";
  }

  // The page
  const score = (hits, n) =>
    n
      ? `${hits} of ${n}${n < few ? "" : ` <small>${Math.round((100 * hits) / n)}%</small>`}`
      : '<span class="none">None counted</span>';
  function table(title, rows, marks, none) {
    const line = (name, r, tag = "") =>
      `<tr class="${tag}"><th scope="row">${name}${r.recent || r.unknown ? `<small>${[r.recent && r.recent + " too recent", r.unknown && r.unknown + " unclear"].filter(Boolean).join(", ")}</small>` : ""}</th>${marks.map(([mark]) => `<td>${score(r[mark], r.n)}</td>`).join("")}</tr>`;
    return `<table class="rates"><thead><tr><th scope="col">${title}</th>${marks.map(([, label]) => `<th scope="col">${label}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => line(r.way || none, r, r.way ? "" : "none")).join("")}${rows.length > 1 ? line("All", total(rows), "all") : ""}</tbody></table>`;
  }
  const left = (rows, noun, unclear) => {
    const { recent, unknown } = total(rows);
    const parts = [
      recent &&
        `${plural(recent, noun)} from the last ${wait} days, even if answered, because the others need more time`,
      unknown && unclear(unknown),
    ].filter(Boolean);
    return parts.length
      ? `<p class="hint">Left out: ${parts.join(", and ")}.</p>`
      : "";
  };
  function page() {
    const { jobs, people } = ui.data(),
      rows = applications(jobs),
      sent = outreach(people),
      tip = advise(rows, sent),
      open = unrecorded().length;
    const head = ui.heading(
      "Response rates",
      "Which ways of applying and writing get you answers.",
      "",
      btn("nav:Overview", "Overview", "arrow-left", "link"),
    );
    if (!rows.length && !sent.length)
      return (
        head +
        ui.blank(
          "chart-no-axes-column",
          "Nothing to compare yet",
          "Add the applications and messages you sent, and their answers are counted here.",
          btn("edit:jobs", "Add application", "plus"),
        )
      );
    const ready = [rows, sent].some((list) => comparable(list).length > 1);
    return `${head}<div class="rates-page">
    <section class="tip"><p>${
      tip
        ? esc(tip.text)
        : ready
          ? "No way clearly stands out. The differences so far are small enough to be chance."
          : `Too early to compare. That takes at least ${enough} counted applications or contacts in each of two ways.`
    }</p>${tip ? btn(tip.action, tip.label) : ""}</section>
    <section><h2>Applications</h2>${
      rows.length
        ? table(
            "How you applied",
            rows,
            [
              ["screening", "Reached screening"],
              ["interview", "Reached interview"],
            ],
            "Not recorded",
          ) +
          left(
            rows,
            "application",
            (n) =>
              `${plural(n, "closed role")} with no record of how far ${n === 1 ? "it" : "they"} got`,
          )
        : "<p>No applications yet.</p>"
    }${open ? `<div class="blocker"><p>${plural(open, "application does", "applications do")} not say how you applied.</p>${btn("rates-review", "Record")}</div>` : ""}</section>
    <section><h2>Outreach</h2>${
      sent.length
        ? table(
            "Where you wrote",
            sent,
            [["replied", "Replied or met"]],
            "No contact details",
          ) +
          left(
            sent,
            "contact",
            (n) =>
              `${plural(n, "closed contact")} with no record of a reply or of none`,
          )
        : "<p>No messages sent yet.</p>"
    }</section>
    <p class="hint">These are your own numbers, not proof of what caused them. The roles, the timing and your fit matter too. Percentages start at ${few}.</p></div>`;
  }
  // The way in, below the totals on Overview.
  const entry = () => {
    const { jobs, people } = ui.data();
    return jobs.some(applied) || people.some((x) => x.status !== "Draft")
      ? `<button type="button" class="link idle" data-do="nav:Response rates">Compare ways of applying and writing${icon("chevron-right")}</button>`
      : "";
  };

  // Many older records at once. Suggestions are filled in to be checked, and
  // nothing is stored until Save.
  function review() {
    const { people } = ui.data();
    const list = unrecorded()
      .map((x) => ({ x, s: suggest(x, people) }))
      .sort((a, b) => !!b.s?.way - !!a.s?.way || !!b.s - !!a.s);
    const some = list.slice(0, batch),
      found = some.filter(({ s }) => s?.way).length;
    ui.modal(
      "How did you apply?",
      `<p>${found ? `${plural(found, "suggestion is", "suggestions are")} filled in from your records. Check ${found === 1 ? "it" : "them"} before you save.` : "Your records do not show how these were made."} Leave the ones you do not remember.</p>` +
        some
          .map(
            ({ x, s }) =>
              `<label class="way"><span><b>${esc(x.name)}</b> ${esc(x.company)}, ${ago(x.date)}${s ? `<small>${because(s)}</small>` : ""}</span>${menu("way:" + x.id, s?.way)}</label>`,
          )
          .join("") +
        (list.length > batch
          ? `<p>${list.length - batch} more after these.</p>`
          : ""),
      (v) => {
        const chosen = some.map(({ x }) => x).filter((x) => v["way:" + x.id]);
        if (!chosen.length) return ui.problem("Choose how you applied first.");
        ui.close();
        ui.change(
          chosen,
          (x) => ({ via: v["way:" + x.id] }),
          "Recorded for " + plural(chosen.length, "application"),
        );
      },
    );
  }
  function act(op, value) {
    if (op === "rates-review") review();
    if (op === "rates-use") {
      const x = ui.data().jobs.find((x) => x.id === value),
        { way } = suggest(x, ui.data().people);
      ui.change([x], () => ({ via: way }), "Applied through: " + way);
    }
    if (op === "rates-fill") {
      const el = document.querySelector("dialog [name=via]");
      el.value = value;
      el.focus();
      // Typing and choosing are kept as a draft the same way.
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  return { act, entry, field, note, page, refresh };
}
