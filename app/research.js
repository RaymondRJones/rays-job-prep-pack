// Turns a company research answer into a cheat sheet and checks its sources.
import { marked } from "./vendor/marked.esm.js";
import { day } from "./data.js";
import { company, daysSince } from "./records.js";

const sections = [
  ["glance", "At a glance", /^(at a glance|cheat sheet)/i],
  ["news", "Recent news", /^recent news/i],
  ["role", "This role", /^this role/i],
  ["reasons", "Reasons to be interested", /^reasons/i],
  ["questions", "Questions to ask", /^questions/i],
  ["watch", "Watch out for", /^watch out/i],
];
const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
// The newest date in a source label as [year, month], month 0 if not given.
function dated(text) {
  const found = [
    ...text.matchAll(
      /(?:\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?:\d{1,2},?\s+)?)?\b(20\d\d)\b/gi,
    ),
  ].map((m) => [
    Number(m[2]),
    m[1] ? months.indexOf(m[1].toLowerCase()) + 1 : 0,
  ]);
  return found.sort((a, b) => b[0] - a[0] || b[1] - a[1])[0] ?? null;
}
function links(tokens = []) {
  return tokens.flatMap((t) =>
    t.type === "link" && /^https?:\/\//i.test(t.href) && URL.canParse(t.href)
      ? [{ host: new URL(t.href).hostname.replace(/^www\./, ""), text: t.text }]
      : [
          ...links(t.tokens),
          ...(t.items ?? []).flatMap((item) => links(item.tokens)),
        ],
  );
}
// "blog.acme.com" and "acme.co.uk" belong to Acme, "acme.jobs.com" may not.
export function ownSite(host, name) {
  const slug = company(name).replaceAll(" ", ""),
    labels = host.split(".");
  const main =
    labels.length > 2 && /^(com?|org|net|ac|gov)$/.test(labels.at(-2))
      ? labels.at(-3)
      : labels.at(-2);
  return !!slug && main === slug;
}
// What is wrong with the source of one fact, or "".
function problem(found, text) {
  if (!found.length) return "No source";
  const date = [...found.map((x) => x.text), text]
    .map(dated)
    .filter(Boolean)
    .sort((a, b) => b[0] - a[0] || b[1] - a[1])[0];
  if (!date) return "No date";
  const [year, month] = day().split("-").map(Number);
  // Without a month, give the benefit of the doubt.
  return (year - date[0]) * 12 + month - (date[1] || 12) > 18
    ? "From " + date[0]
    : "";
}
const parsed = new WeakMap();
// Returns null when the answer is not a cheat sheet. It is then shown as written.
export function brief(message, name) {
  if (parsed.has(message)) return parsed.get(message);
  let sheet = null;
  try {
    if (message.content.length <= 20000) sheet = read(message.content, name);
  } catch {
    // The plain answer is still shown.
  }
  parsed.set(message, sheet);
  return sheet;
}
function read(text, name) {
  const found = {};
  let lead = "",
    now = null,
    started = false;
  for (const token of marked.lexer(text)) {
    if (token.type === "heading") {
      started = true;
      const match = sections.find(([, , pattern]) =>
        pattern.test(token.text.replace(/[*_]/g, "").trim()),
      );
      // A section this does not know would be lost, so show the full answer.
      if (!match) return null;
      now = found[match[0]] ??= [];
    } else if (!started) lead += token.raw;
    else if (token.type === "space" || token.type === "hr") continue;
    else if (token.type === "paragraph" && /^sources:?$/i.test(token.text))
      // Some agents repeat every source in a list at the end.
      now = [];
    else
      for (const item of token.type === "list" ? token.items : [token])
        now.push({
          text: (item.text ?? item.raw).trim(),
          links: links(item.tokens),
        });
  }
  if (!found.glance?.length || Object.keys(found).length < 3) return null;
  const facts = [...found.glance, ...(found.news ?? [])].filter(
    (x) => !/\bunknown\b/i.test(x.text.replace(/\bdate unknown\b/gi, "")),
  );
  // News starts with its own date, which counts when the source has none.
  for (const x of facts)
    x.problem = problem(
      x.links,
      found.news?.includes(x) ? x.text.replace(/\[[^\]]*\]\([^)]*\)/g, "") : "",
    );
  const count = (test) => facts.filter(test).length;
  return {
    lead,
    parts: sections
      .filter(([key]) => found[key]?.length)
      .map(([key, title]) => ({ key, title, items: found[key] })),
    total: facts.length,
    own: count((x) => x.links.some((l) => ownSite(l.host, name))),
    missing: count((x) => x.problem === "No source"),
    undated: count((x) => x.problem === "No date"),
    old: count((x) => x.problem.startsWith("From")),
  };
}
// Research never sees the resume, so its facts can go into a message as they are.
export function facts(message, name) {
  const sheet = brief(message, name);
  if (!sheet) return "";
  const plain = (text) =>
    text
      .replace(/\s*\(?\[[^\]]*\]\([^)]*\)\)?/g, "")
      .replace(/[*_`]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  return [
    plain(sheet.lead),
    // Only what has a dated source is worth repeating to a recruiter.
    ...(sheet.parts.find((x) => x.key === "news")?.items ?? [])
      .filter((x) => !x.problem)
      .slice(0, 3)
      .map((x) => "- " + plain(x.text)),
  ].join("\n");
}
export const stale = (s) => daysSince(s.date) >= 14;

export function createResearch({ esc, icon, btn, markdown }) {
  const plural = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);
  function checks(x, name) {
    const notes = [
      x.own && plural(x.own, "links", "link") + ` to ${esc(name)}'s own site`,
      x.missing && plural(x.missing, "has", "have") + " no source",
      x.undated && plural(x.undated, "has", "have") + " no date",
      x.old && plural(x.old, "is", "are") + " over 18 months old",
    ].filter(Boolean);
    return `<p class="hint">${icon("link", 13)}${plural(x.total, "fact")}${notes.length ? ": " + notes.join(", ") : ""}. RayJobPrep checks that sources are given, not that they are right. Open the ones you plan to mention.</p>`;
  }
  function sheet(message, i, name, last) {
    const x = brief(message, name);
    if (!x) return "";
    return `<article class="brief"><div class="lead">${markdown(x.lead, true)}</div>${x.total ? checks(x, name) : ""}${last ? `<div class="quick">${btn("reach:" + i, "Write to someone there", "send")}</div>` : ""}<div class="parts">${x.parts
      .map(
        ({ key, title, items }) =>
          `<section class="part-${key}"><h2>${title}</h2><ul>${items
            .map(
              (item) =>
                `<li>${markdown(item.text, true)}${item.problem && !(item.problem === "No date" && /date unknown/i.test(item.text)) ? `<em class="${item.problem === "No source" ? "late" : "soon"}">${item.problem}</em>` : ""}</li>`,
            )
            .join("")}</ul></section>`,
      )
      .join("")}</div></article>`;
  }
  return { sheet };
}
