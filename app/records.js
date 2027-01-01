// Rules about records and AI sessions. Nothing here touches the page.
import { marked } from "./vendor/marked.esm.js";
import { criteria, day, themes } from "./data.js";

export const steps = ["Saved", "Applied", "Screening", "Interview", "Offer"];
export const closed = ["Rejected", "Withdrawn", "Dismissed", "Closed"];
export const active = [...steps.slice(1), "Sent", "Replied", "Meeting"];
export const reached = (x, stage) =>
  steps.indexOf(steps.includes(x.status) ? x.status : x.reached) >=
  steps.indexOf(stage);
// Roles dropped before applying were never applications. Older records do not
// say how far they got, so a closed one without that still counts.
export const applied = (x) =>
  x.status !== "Saved" && !(closed.includes(x.status) && x.reached === "Saved");
// A record dated when it was saved or drafted gets a new date once it is sent.
export const sends = (from, to) =>
  ["Saved", "Draft"].includes(from) && active.includes(to);

export const logged = (x, entry) => ({ log: [...(x.log ?? []), entry] });
// The one place records change, so the timeline cannot miss a status.
// Rejected and withdrawn roles keep the furthest stage they got to.
export function update(x, v) {
  const next = { ...v },
    was = x.status;
  if (v.status && v.status !== x.status) {
    const entry = {
      at: !x.status || sends(x.status, v.status) ? (v.date ?? x.date) : day(),
      status: v.status,
    };
    const message = v.draft ?? x.draft;
    if (x.status === "Draft" && v.status === "Sent" && message?.trim()) {
      entry.note = message.trim();
      next.draft = "";
    }
    if (v.status !== "Saved")
      for (const name of ["opened", "run"]) if (x[name]) next[name] = "";
    Object.assign(next, logged(v.log ? v : x, entry));
  } else if (v.date && v.date !== x.date) {
    // Correcting the date also corrects the entry that came from it.
    const last = x.log?.findLast((entry) => entry.status);
    if (last?.at === x.date && last.status === x.status)
      next.log = (v.log ?? x.log).map((entry) =>
        entry === last ? { ...entry, at: v.date } : entry,
      );
  }
  return Object.assign(
    x,
    next,
    steps.includes(v.status)
      ? { reached: v.status }
      : steps.includes(was) && !x.reached
        ? { reached: was }
        : {},
  );
}
// When this person was last in touch, as far as the record shows.
export const lastContact = (x) =>
  [
    ...(x.status === "Draft" ? [] : [x.date]),
    ...(x.log ?? [])
      .filter(
        (e) => e.note || ["Sent", "Replied", "Meeting"].includes(e.status),
      )
      .map((e) => e.at),
  ]
    .sort()
    .at(-1) ?? "";
// What to do after applying, unless something is already planned.
export const followUp = (x) =>
  x.due > day() ? {} : { due: day(7), next: x.next || "Follow up" };
export const unsent = (x) => !!x.draft?.trim() && !closed.includes(x.status);
export const daysSince = (d) =>
  Math.round((Date.parse(day()) - Date.parse(d)) / 86400000);

// Duplicates
// Every offered job is compared with every record, so the same few texts are
// worked out again and again. Keep the answers.
function remember(work) {
  const known = new Map();
  return (text) => {
    if (!known.has(text)) {
      if (known.size >= 5000) known.clear();
      known.set(text, work(text));
    }
    return known.get(text);
  };
}
const plain = remember((text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, " ")
    .trim(),
);
export const company = (text) =>
  plain(text)
    .replace(/ (inc|llc|ltd|corp|gmbh)$/, "")
    .trim();
const tracking =
  /^(utm_.*|ref|refid|src|source|gh_src|lever-source.*|trk|trackingid|fbclid|gclid)$/i;
function address(text) {
  const value = String(text ?? "").trim();
  if (!/^(https?:\/\/|[\w-]+(\.[\w-]+)+([/?#:]|$))/i.test(value)) return null;
  const full = /^https?:/i.test(value) ? value : "https://" + value;
  return URL.canParse(full) ? new URL(full) : null;
}
// The same posting often arrives with different tracking parameters.
export const onSimplify = (link) =>
  /(^|\.)simplify\.jobs$/.test(linkKey(link).split(/[/?#:]/)[0]);
export const linkKey = remember((text) => {
  const url = address(text);
  if (!url) return "";
  const params = [...url.searchParams]
    .filter(([name]) => !tracking.test(name))
    .map((pair) => pair.join("="))
    .sort()
    .join("&");
  return (
    url.hostname.replace(/^www\./, "") +
    url.pathname.replace(/\/+$/, "") +
    (params && "?" + params) +
    (/^#!?\//.test(url.hash) ? url.hash : "")
  );
});
const host = (key) => key.split(/[/?#]/)[0];
const roleKey = (x) =>
  company(x.company ?? "") && plain(x.name ?? "")
    ? company(x.company) + "|" + plain(x.name)
    : "";
// One employer can post the same title twice. Different links on the same site
// are different postings, the same title on two sites is probably one.
function same(a, b) {
  const [x, y] = [linkKey(a.channel), linkKey(b.channel)];
  if (x && x === y) return true;
  return (
    !!roleKey(a) &&
    roleKey(a) === roleKey(b) &&
    !(x && y && host(x) === host(y))
  );
}
export const duplicateOf = (x, jobs) =>
  jobs.find((other) => other.id !== x.id && same(x, other));
export function duplicates(jobs) {
  const groups = new Map(),
    found = new Map();
  for (const x of jobs)
    for (const key of [linkKey(x.channel), roleKey(x)])
      if (key) groups.set(key, [...(groups.get(key) ?? []), x]);
  for (const group of groups.values())
    if (group.length > 1)
      for (const x of group) {
        const other = duplicateOf(x, group);
        if (other) found.set(x.id, other);
      }
  return found;
}

// AI answers
const words = (text) => text.split(/\s+/).filter(Boolean);
const cellText = (tokens) =>
  tokens
    .map((t) =>
      t.tokens
        ? cellText(t.tokens)
        : ["html", "br"].includes(t.type)
          ? " "
          : t.text,
    )
    .join("");
const href = (tokens = []) => {
  for (const t of tokens) {
    const found = t.type === "link" ? t.href : href(t.tokens);
    if (/^https?:\/\//i.test(found) && URL.canParse(found)) return found;
  }
  return "";
};
const parsed = new WeakMap();
// Long answers can stall the parser, so those stay plain text.
function blocks(message) {
  if (!parsed.has(message)) {
    let list = [];
    try {
      if (message.content.length <= 20000) list = marked.lexer(message.content);
    } catch {
      // The plain answer is still shown.
    }
    parsed.set(message, [...list]);
  }
  return parsed.get(message);
}
const tables = (message) =>
  blocks(message)
    .filter((t) => t.type === "table")
    .map((t) => ({
      heads: t.header.map((c) => cellText(c.tokens).trim().toLowerCase()),
      rows: t.rows.map((row) => row.map((c) => cellText(c.tokens).trim())),
      links: t.rows.map((row) => row.map((c) => href(c.tokens))),
    }));
const at = (heads, pattern) => heads.findIndex((name) => pattern.test(name));
// What the answer says before its first heading or table.
export function summary(message) {
  const list = blocks(message);
  const end = list.findIndex((t) => ["heading", "table"].includes(t.type));
  return list
    .slice(0, Math.max(end, 0))
    .map((t) => t.raw)
    .join("");
}
export const priorities = ["High", "Medium", "Low"];
// Reads the rewrite tables the resume and LinkedIn prompts ask for. Anything
// else gives an empty list and the answer is shown as written.
export function suggestions(s) {
  if (s.index > 1) return [];
  return s.messages.flatMap((m, i) => {
    if (m.role !== "assistant") return [];
    let row = 0;
    return tables(m).flatMap(({ heads, rows }) => {
      const from = at(heads, /^(bullet|quote|original)/),
        to = at(heads, /^(rewrite|suggest)/),
        why = at(heads, /^(what is missing|missing|reason|why)/),
        reason = at(heads, /^(reason|why)/),
        score = at(heads, /^score/),
        need = at(heads, /^necessity/);
      if (from < 0 || to < 0 || from === to) return [];
      return rows.flatMap((cells) => {
        const key = i + "." + row++;
        const [before, after] = [cells[from] ?? "", cells[to] ?? ""];
        const points = parseFloat(cells[score]),
          weight = parseFloat(cells[need]);
        if (
          points >= 8 ||
          words(after).length < 4 ||
          /^(leave|keep|no change|unchanged|n\/a)\b/i.test(after)
        )
          return [];
        const level =
          weight >= 8 || points <= 3
            ? "High"
            : weight >= 5 || points <= 6
              ? "Medium"
              : weight || points
                ? "Low"
                : "Medium";
        return [
          {
            key,
            message: i,
            before: unquote(before),
            after: unquote(after),
            why: cells[why] ?? "",
            reason: reason === why ? "" : (cells[reason] ?? ""),
            score: Number.isNaN(points) ? "" : points,
            priority: level,
            state: s.decisions?.[key] ?? "open",
          },
        ];
      });
    });
  });
}
// Bullets the AI scored as already strong.
export const strengths = (s, i) =>
  tables(s.messages[i]).flatMap(({ heads, rows }) => {
    const from = at(heads, /^(bullet|quote|original)/),
      score = at(heads, /^score/);
    return rows
      .map((cells) => ({
        before: unquote(cells[from] ?? ""),
        score: parseFloat(cells[score]),
      }))
      .filter((x) => x.before && x.score >= 8);
  });
export const openSuggestions = (s) =>
  suggestions(s).filter((x) => x.state === "open");
const unquote = (text) =>
  text
    .trim()
    .replace(/^(?:[-*•·▪◦–—]|\d+[.)])\s+/, "")
    .replace(/^["“”`]+|["“”`]+$/g, "")
    .trim();
// Allows for different spacing and quote marks.
function pattern(quote) {
  const clean = unquote(quote).replace(/\.$/, "");
  if (clean.length < 8) return "";
  return words(clean)
    .map((word) =>
      word
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/['‘’]/g, "['‘’]")
        .replace(/["“”]/g, '["“”]'),
    )
    .join("\\s+");
}
export function findQuote(text, quote) {
  const source = pattern(quote);
  return !!source && new RegExp(source).test(text);
}
// Where to put a rewrite. The passage must appear exactly once, and a resume
// bullet must match whole, or the edit could land in the wrong job.
export function findPassage(text, quote, bullet) {
  const source = pattern(quote);
  if (!source) return null;
  const [lead, end] = bullet
    ? ["^([ \\t]*(?:[-*•·▪◦–—]|\\d+[.)])?[ \\t]*)", "(?=[ \\t]*\\r?$)"]
    : ["(?<![\\p{L}\\p{N}])()", "(?![\\p{L}\\p{N}])"];
  const found = [
    ...text.matchAll(new RegExp(`${lead}(${source}\\.?)${end}`, "gmu")),
  ];
  if (found.length !== 1) return null;
  const [{ index, 1: before, 2: now }] = found,
    rest = text.slice(index + before.length + now.length);
  // A next line in lowercase is the rest of the same bullet.
  if (bullet && /^[ \t]*\r?\n[ \t]*[a-z(&,]/.test(rest)) return null;
  return { now, start: index + before.length };
}
// The resume with every open suggestion in place. "mark" wraps each change.
export function suggested(text, list, mark = (x) => x.after) {
  const places = list
    .map((x) => ({ x, ...findPassage(text, x.before, true) }))
    .filter((p) => p.now)
    .sort((a, b) => a.start - b.start);
  let out = "",
    end = 0;
  const used = [];
  for (const { x, now, start } of places) {
    if (start < end) continue;
    out += text.slice(end, start) + mark(x, used.length);
    end = start + now.length;
    used.push(x);
  }
  return { text: out + text.slice(end), used };
}
// "3 days ago" says more about a job posting than its date.
export function posted(date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date ?? "")) return date ?? "";
  const n = Math.max(0, daysSince(date));
  return n < 1 ? "today" : n < 2 ? "yesterday" : n + " days ago";
}
// Openings listed in a Find roles answer.
export function openings(s, i) {
  if (s.index !== 8) return [];
  const known = (text = "") =>
    /^(unknown|n\/a|not (stated|listed|given)|none|-|—)?\.?$/i.test(text)
      ? ""
      : text;
  return tables(s.messages[i]).flatMap(({ heads, rows, links }) => {
    const col = (pattern) => at(heads, pattern);
    const [name, firm, place, pay, posted, url, why] = [
      /^(role|title|job)/,
      /^company/,
      /^location/,
      /^(pay|salary)/,
      /^posted/,
      /^(link|url)/,
      /^why/,
    ].map(col);
    if (name < 0 || firm < 0) return [];
    return rows.flatMap((cells, n) =>
      known(cells[name]) && known(cells[firm])
        ? [
            {
              name: cells[name],
              company: cells[firm],
              location: known(cells[place]),
              pay: known(cells[pay]),
              posted: known(cells[posted]),
              why: known(cells[why]),
              channel: links[n][url] || links[n][name] || "",
            },
          ]
        : [],
    );
  });
}
// The scores in a Story coach answer, or null when it is not in that form.
export function storyReview(message) {
  const list = tables(message).map(({ heads, rows }) => ({
    rows,
    col: (pattern) => at(heads, pattern),
  }));
  const card = list.find(({ col }) => col(/^criteri/) >= 0),
    fits = list.find(({ col }) => col(/^theme/) >= 0);
  const overall = parseFloat(
    /overall[^\d\n]{0,20}(\d+(?:\.\d+)?)\s*\/\s*10/i.exec(message.content)?.[1],
  );
  if (!card || !(overall >= 1 && overall <= 10)) return null;
  const pick = ({ rows, col }, names, first) => {
    const at = col(first);
    return names.flatMap((name) => {
      const cells = rows.find(
        (cells) => cells[at]?.toLowerCase() === name.toLowerCase(),
      );
      return cells ? [[name, (pattern) => cells[col(pattern)] ?? ""]] : [];
    });
  };
  const scores = pick(card, criteria, /^criteri/)
    .map(([name, cell]) => ({
      name,
      score: parseFloat(cell(/^score/)),
      evidence: unquote(cell(/^evidence/)),
      raise: cell(/^what would/),
    }))
    .filter((x) => x.score >= 1 && x.score <= 10);
  if (scores.length !== criteria.length) return null;
  const all = blocks(message),
    from = all.findIndex(
      (t) => t.type === "heading" && !/^(score|theme)/i.test(t.text),
    ),
    start = all.findIndex(
      (t) => t.type === "heading" && /^stronger version/i.test(t.text),
    ),
    end = all.findIndex((t, i) => i > start && t.type === "heading");
  return {
    overall,
    scores,
    themes: fits
      ? pick(fits, themes, /^theme/).map(([name, cell]) => ({
          name,
          fit: /^strong/i.test(cell(/^fit/)) ? "Strong" : "Possible",
          question: cell(/^question/),
        }))
      : [],
    draft:
      start < 0
        ? ""
        : all
            .slice(start + 1, end < 0 ? undefined : end)
            .map((t) => t.raw)
            .join("")
            .replace(/^> ?/gm, "")
            .replace(/\*\*/g, "")
            .trim(),
    // Everything after the tables, for reading.
    rest:
      from < 0
        ? ""
        : all
            .slice(from)
            .filter((t) => t.type !== "table")
            .map((t) => t.raw)
            .join(""),
  };
}
// The requirement table of a role match, or null.
export function roleMatch(s) {
  for (const m of s.index === 6 ? s.messages.toReversed() : []) {
    if (m.role !== "assistant") continue;
    for (const { heads, rows } of tables(m)) {
      const need = at(heads, /^requirement/),
        verdict = at(heads, /^verdict/);
      if (need < 0 || verdict < 0) continue;
      const pick = (pattern) =>
        rows
          .filter((cells) => pattern.test(cells[verdict] ?? ""))
          .map((cells) => cells[need]);
      return {
        shown: pick(/^shown/i),
        partial: pick(/^partial/i),
        missing: pick(/^not shown/i),
        unclear: pick(/^unclear/i),
      };
    }
  }
  return null;
}
// The fewest changes from one list to another, as [kind, item].
function changes(a, b) {
  if (a.length * b.length > 250000)
    return [...a.map((x) => ["del", x]), ...b.map((x) => ["ins", x])];
  const size = a.map(() => new Uint16Array(b.length + 1));
  size.push(new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      size[i][j] =
        a[i] === b[j]
          ? size[i + 1][j + 1] + 1
          : Math.max(size[i + 1][j], size[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;)
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push(["", a[i++]]);
      j++;
    } else if (
      j === b.length ||
      (i < a.length && size[i + 1][j] >= size[i][j + 1])
    )
      out.push(["del", a[i++]]);
    else out.push(["ins", b[j++]]);
  return out;
}
// Word changes as [kind, text], where kind is "", "del" or "ins".
export function diff(before, after) {
  const out = [];
  for (const [kind, word] of changes(words(before), words(after)))
    if (out.at(-1)?.[0] === kind) out.at(-1)[1] += " " + word;
    else out.push([kind, word]);
  return out;
}
// Line changes in the same form. A rewritten line is ["edit", its word changes].
export function compareLines(before, after) {
  const lines = (text) =>
    text
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);
  const out = [];
  let gone = [],
    fresh = [];
  const flush = () => {
    gone.forEach((line, i) =>
      out.push(
        i < fresh.length ? ["edit", diff(line, fresh[i])] : ["del", line],
      ),
    );
    for (const line of fresh.slice(gone.length)) out.push(["ins", line]);
    gone = [];
    fresh = [];
  };
  for (const [kind, line] of changes(lines(before), lines(after)))
    if (kind) (kind === "del" ? gone : fresh).push(line);
    else {
      flush();
      out.push(["", line]);
    }
  flush();
  return out;
}

// Sent or applied, two weeks without a change and nothing planned.
export const quiet = (x) =>
  ["Applied", "Sent"].includes(x.status) &&
  !x.due &&
  daysSince(lastContact({ ...x, log: x.log ?? [] })) >= 14;
// Every line is counted from the records. Nothing is estimated.
export function blockers(data, connected) {
  const jobs = data.jobs.filter(applied),
    list = [],
    count = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);
  const add = (action, label, text) => list.push({ action, label, text });
  if (connected && !data.resume.trim())
    add(
      "nav:Profile",
      "Add resume",
      "No resume saved, so AI advice stays generic.",
    );
  for (const x of data.jobs.filter((x) => x.status === "Interview")) {
    if (data.history.some((s) => s.index === 7 && linked(s, x))) continue;
    add(
      "prepare:jobs:" + x.id,
      "Research",
      `Interview stage at ${x.company}, no company research yet.`,
    );
    break;
  }
  const review = data.history.find((s) =>
    openSuggestions(s).some((x) => x.priority === "High"),
  );
  if (review) {
    const n = openSuggestions(review).filter((x) => x.priority === "High");
    add(
      "session:" + review.id,
      "Review",
      `${count(n.length, "high-priority suggestion")} open in ${review.title}.`,
    );
  }
  const idle = data.jobs.filter((x) => active.includes(x.status) && !x.due);
  if (idle.length)
    add(
      "idle",
      "Plan",
      `${count(idle.length, "active application has", "active applications have")} no next step.`,
    );
  const heard = jobs.filter((x) => reached(x, "Screening")).length;
  if (jobs.length >= 10 && heard / jobs.length < 0.1)
    add(
      "agent:0",
      "Check resume",
      `${heard} of ${jobs.length} applications reached a screening.`,
    );
  const saved = data.jobs.filter((x) => x.status === "Saved").length;
  if (saved >= 5 && !jobs.some((x) => daysSince(x.date) < 7))
    add(
      "stat:5",
      "Decide",
      `No applications in the last 7 days, with ${saved} saved roles waiting.`,
    );
  return list;
}
// Sessions from before this link existed are matched by role and company.
export function linked(s, job) {
  if (s.job) return s.job === job.id;
  const { role } = JSON.parse(s.messages[1].content);
  return role?.title === job.name && role.company === job.company;
}

// Outreach sessions started from a contact begin with "Name at Company".
export const isAbout = (s, k, x) =>
  k === "jobs"
    ? linked(s, x)
    : s.person
      ? s.person === x.id
      : s.index === 3 &&
        shared(s).input.startsWith(x.name + " at " + x.company + "\n");
export const shared = (s) => JSON.parse(s.messages[1].content);
