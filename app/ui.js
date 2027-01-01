import icons from "./vendor/icons.js";
import version from "./vendor/version.js";
import { validateBackup } from "./backup.js";
import { createApply } from "./apply.js";
import { createHub } from "./hub.js";
import { showPdf } from "./viewer.js";
import { marked } from "./vendor/marked.esm.js";
import {
  agents,
  day,
  empty,
  example,
  prompt,
  retired,
  webTools,
} from "./data.js";
import {
  active,
  applied,
  closed,
  company as sameName,
  duplicateOf,
  duplicates,
  findPassage,
  findQuote,
  linked,
  logged,
  openings,
  openSuggestions,
  quiet,
  reached,
  sends,
  steps,
  suggested,
  suggestions,
  unsent,
  update,
} from "./records.js";
import { createViews } from "./product.js";
import { createResearch, facts } from "./research.js";
import { linkedinUrl, readable, readFile } from "./resume.js";
const $ = (s) => document.querySelector(s);
const main = $("main"),
  dialog = $("dialog");
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;")
    .replaceAll(">", "&gt;");
function icon(name, size = 16) {
  if (!icons[name]) console.error("Missing icon " + name);
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name] || ""}</svg>`;
}
const btn = (action, label, i = "", style = "") =>
  `<button type="button" class="${style}" data-do="${esc(action)}">${i ? icon(i) : ""}${esc(label)}</button>`;
// Icon-only button. The label doubles as the tooltip.
const action = (name, label, i) =>
  `<button type="button" class="act" data-do="${esc(name)}" aria-label="${esc(label)}" title="${esc(label)}">${icon(i)}</button>`;
const options = (list, v) =>
  list
    .map(
      (item) => `<option ${item === v ? "selected" : ""}>${esc(item)}</option>`,
    )
    .join("");
const field = (label, name, value = "", type = "text", attrs = "") =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
const area = (label, name, value = "", hint = "") =>
  `<label>${label}<textarea name="${name}" placeholder="${esc(hint)}">${esc(value)}</textarea></label>`;
const select = (label, name, list, v) =>
  `<label>${label}<select name="${name}">${options(list, v)}</select></label>`;
const date = (d, opts = { month: "short", day: "numeric" }) =>
  d ? new Date(d + "T12:00").toLocaleDateString("en-US", opts) : "—";
const ago = (d) =>
  d === day()
    ? "Today"
    : d === day(-1)
      ? "Yesterday"
      : date(
          d,
          d.slice(0, 4) === day().slice(0, 4)
            ? undefined
            : { month: "short", day: "numeric", year: "numeric" },
        );
const uuid = () => crypto.randomUUID();
const output = $("output");
let timer,
  buttons = [],
  waiting = [];
// Each action is a [label, function] pair. Messages with actions stay up longer.
function toast(msg, actions = [], time = actions.length ? 10000 : 4200) {
  clearTimeout(timer);
  buttons = actions.map(([, run]) => run);
  output.innerHTML =
    `<span>${esc(msg)}</span>` +
    actions.map(([label], i) => btn(i ? "undo:" + i : "undo", label)).join("") +
    action("hide", "Dismiss message", "x");
  // An open dialog covers the page, so the message has to sit inside it.
  (dialog.open ? dialog : document.body).append(output);
  const start = () => (timer = setTimeout(hide, time));
  // Nobody should lose Undo while reaching for it.
  output.onpointerenter = output.onfocusin = () => clearTimeout(timer);
  output.onpointerleave = output.onfocusout = start;
  start();
}
function hide() {
  clearTimeout(timer);
  buttons = [];
  output.innerHTML = "";
  // Anything queued waits until the current action has had its say.
  setTimeout(() => {
    if (waiting.length && !output.innerHTML) toast(...waiting.shift());
  });
}
// News that arrives on its own must not push out an Undo.
const notify = (...message) =>
  buttons.length ? waiting.push(message) : toast(...message);
// An Undo action that saves and redraws after putting things back.
const undoable = (back) => [
  [
    "Undo",
    () => {
      back();
      save();
      render();
    },
  ],
];
const problem = (msg) => toast(msg, [], 9000);
// For screen readers, when the change on screen has no message of its own.
const say = (text) => ($("#announce").textContent = text);
dialog.onclose = () => {
  // Show or clear the "Unsaved edits" mark left by a closed editor.
  if (!dialog.open && dialog.className === "sheet" && $(".list .line"))
    redraw();
  if (dialog.open) return;
  const draft = dialog.querySelector("#record")?.dataset.draft;
  document.body.append(output);
  dialog.innerHTML = "";
  land();
  if (draft && Object.keys(drafts()).some((name) => name.startsWith(draft)))
    notify("Draft kept. Open it again to finish or discard it.");
};
const providers = ["Claude Code", "Codex", "Gemini"];
const agentConfig = (c) =>
  providers.includes(c?.provider)
    ? { provider: c.provider, model: c.model || "" }
    : { provider: "", model: "" };
// Claude models are short names such as "sonnet".
const modelName = (id) =>
  /^[a-z]+$/.test(id) ? id[0].toUpperCase() + id.slice(1) : id;
const agentName = (c) =>
  c.provider
    ? c.provider + (c.model ? " · " + modelName(c.model) : "")
    : "Connect agent";
const valid = (v) => {
  try {
    validate(v);
    return v;
  } catch {
    return null;
  }
};
const loaded = await api.load().catch(() => {
  main.textContent =
    "Cannot access secure storage. Check your account on this computer and available disk space, then reopen RayJobPrep.";
  return null;
});
if (!loaded) throw Error("Workspace unavailable");
let notice = "";
let state = valid(loaded.current);
if (!state && (loaded.exists || loaded.previous)) {
  const name = loaded.exists ? await api.quarantine() : null;
  state = valid(loaded.previous);
  notice =
    (name
      ? "Your data file was damaged or unreadable and was set aside as " +
        name +
        ". "
      : "Your data file was missing. ") +
    (state
      ? "RayJobPrep opened the copy saved before your last session."
      : "No earlier copy was found. Restore a backup from Local data.");
}
state ||= { real: empty() };
state.config = agentConfig(state.config);
// How each list was left. Kept on this computer, never in a backup.
const noPrefs = () => ({ sort: {}, filter: {}, view: {}, range: 7 });
state.prefs = { ...noPrefs(), ...state.prefs };
const samplePrefs = noPrefs();
let data = state.real,
  page = "Overview",
  agent = 0,
  session,
  filter = "",
  query = "",
  sort = { by: "date", down: true },
  range = [7, 14, 30].includes(state.prefs.range) ? state.prefs.range : 7,
  // The record open in the details pane, and which suggestions are listed.
  shown = "",
  reviewing = "open",
  // Whether the resume in a review shows the new wording.
  changed = false;
// The resume PDF. An imported one waits here until the profile is saved.
let resumeFile = null,
  newFile = null;
if (state.real.file)
  api.loadResume().then(
    (file) => {
      set({ resumeFile: file });
      if (page === "Profile" || session) drawSheets();
    },
    () => {},
  );
// Records ticked in the list, the last one ticked, and how many rows to draw.
const picked = new Set();
let lastPick,
  limit = 200;
// Long profile texts opened for editing instead of shown as a page.
const editing = new Set();
// Sessions that finished while another page was open.
const unseen = new Set();
// Running session IDs and when each one started.
const running = new Map();
// Sessions started together wait here and run one at a time.
let queue = [];
const demo = () => data !== state.real;
const prefs = () => (demo() ? samplePrefs : state.prefs);
function keepPref(name, value) {
  prefs()[name][page] = value;
  save();
}
let revision = 0,
  savedRevision = 0,
  canUndoRestore = loaded.canUndoRestore;
async function save() {
  clearTimeout(draftTimer);
  const version = ++revision;
  try {
    await api.save(state);
    savedRevision = Math.max(savedRevision, version);
    return true;
  } catch {
    problem("Save failed. Export a backup before closing.");
    return false;
  }
}
window.addEventListener("beforeunload", (event) => {
  if (revision === savedRevision) return;
  if (api.flush(state)) savedRevision = revision;
  else {
    event.preventDefault();
    event.returnValue = false;
  }
});
// Every change to the values declared above goes through here. Modules import
// them by name and always see the current value. A value of undefined is left
// as it was, and a misspelled name stops here instead of being lost.
function set(next) {
  let other;
  ({
    data = data,
    page = page,
    agent = agent,
    session = session,
    filter = filter,
    query = query,
    sort = sort,
    range = range,
    shown = shown,
    reviewing = reviewing,
    changed = changed,
    resumeFile = resumeFile,
    newFile = newFile,
    queue = queue,
    notice = notice,
    limit = limit,
    lastPick = lastPick,
    ...other
  } = next);
  const [unknown] = Object.keys(other);
  if (unknown) throw Error("Unknown state: " + unknown);
}
// Unsaved text is kept with the workspace until its form is submitted.
const drafts = () => (data.drafts ??= {});
let draftTimer;
function keepDraft(name, value) {
  drafts()[name] = value;
  if (name.startsWith("record:") && $("#edited")) $("#edited").hidden = false;
  saveSoon();
}
// For typing, which would otherwise save on every key.
function saveSoon() {
  revision++;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(save, 500);
}
// A failed restore leaves the open workspace as it was.
async function replaceWorkspace(real) {
  clearTimeout(draftTimer);
  await api.replaceWorkspace(state, real);
  canUndoRestore = true;
  savedRevision = revision;
  state.real = real;
  data = state.real;
}
const draftName = (el) =>
  ({
    profile: "profile:" + el.name,
    run: (el.name === "role" ? "role:" : "tool:") + agent,
    reply: "reply:" + session?.id,
    record: el.form?.dataset.draft + el.name,
  })[el.form?.id];
const dropDrafts = (prefix) => {
  for (const name of Object.keys(drafts()))
    if (name.startsWith(prefix)) delete drafts()[name];
};
const nav = [
  ["Overview", "layout-dashboard"],
  ["Apply", "rocket"],
  ["Applications", "briefcase-business"],
  ["Outreach", "send"],
  ["AI tools", "sparkles"],
  ["History", "rotate-ccw-clock"],
  ["Profile", "user-round"],
];
const shortcut = (k) =>
  (navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl ") + k;
const heading = (title, sub, action = "", eyebrow = "") =>
  `<header><div>${eyebrow}<h1>${esc(title)}</h1><p>${esc(sub)}</p></div><div class="actions">${action}</div></header>`;
function sidebar() {
  // Rebuilding the sidebar drops keyboard focus, so put it back afterwards.
  const focused = $("aside").contains(document.activeElement)
    ? document.activeElement.dataset.do
    : "";
  const unused = !data.jobs.length && !data.people.length;
  const news = data.history.filter((s) => unseen.has(s.id)).length;
  const mark = running.size
    ? `<span class="busy"><span class="hide">, ${running.size} running${queue.length ? " and " + queue.length + " queued" : ""}</span></span>`
    : news
      ? `<span class="news">${news}<span class="hide"> new</span></span>`
      : "";
  $("aside").innerHTML =
    `<div class="brand"><img src="icon.svg" alt=""><div>RayJobPrep<span class="version">v${esc(version)}</span></div></div>
    <button type="button" class="find" data-do="palette">${icon("search")}<span>Search</span><kbd>${shortcut("K")}</kbd></button>
    <nav aria-label="Main">${nav.map(([name, i], j) => (j === 4 ? "<small>Prepare</small>" : "") + `<button type="button" class="${page === name ? "active" : ""}" data-do="nav:${name}">${icon(i)}${name}${name === "History" ? mark : ""}</button>`).join("")}</nav>
 <div class="spacer"></div>${demo() || (unused && page !== "Overview") ? btn("demo", demo() ? "Exit sample data" : "Try sample data", demo() ? "log-out" : "panels-top-left") : ""}
 ${btn("backup", "Local data", "database")}
 <button type="button" data-do="config" class="model">${icon("cpu")}<span>AI agent<b>${esc(agentName(state.config) + (state.config.provider && !state.config.model ? " · Choose a model" : ""))}</b></span>${icon("chevrons-up-down", 14)}</button>`;
  $("aside .active")?.setAttribute("aria-current", "page");
  if (focused) $(`aside [data-do="${focused}"]`)?.focus();
}
// Remember what has focus inside an element that is about to be redrawn.
function hold(root) {
  const el = document.activeElement;
  if (!root.contains(el)) return () => {};
  const name = ["pick", "do", "status", "bulk", "next", "message", "job"].find(
    (n) => el.dataset[n],
  );
  // The details pane repeats some controls of the list.
  const area = el.closest("#pane") ? "#pane " : "";
  const at = el.id
    ? "#" + el.id
    : name
      ? `[data-${name}="${CSS.escape(el.dataset[name])}"]`
      : el.name && `[name="${el.name}"]`;
  const caret = el.id === "search" && el.selectionStart;
  return () => {
    const next = (at && root.querySelector(area + at)) || main;
    next.focus({ preventScroll: true });
    if (caret !== false) next.setSelectionRange?.(caret, caret);
  };
}
function render() {
  const restore = hold(main);
  sidebar();
  main.innerHTML =
    (notice
      ? `<div class="notice">${esc(notice)}${btn("dismiss", "Dismiss")}</div>`
      : "") +
    (demo()
      ? '<div class="notice">Sample workspace · Your personal data is separate.' +
        btn("demo", "Exit sample") +
        "</div>"
      : "") +
    {
      Overview: overview,
      Apply: () => hub.page(),
      Applications: tracker,
      Outreach: tracker,
      "AI tools": tools,
      History: historyPage,
      Profile: profile,
    }[page]();
  profileState();
  if (session) enhance();
  tick();
  restore();
  drawSheets();
}
// Put the real PDF in place of the text version, where there is one.
async function drawSheets() {
  const el = main.querySelector("[data-sheet]");
  const file =
    newFile ?? (resumeFile?.id === state.real.file ? resumeFile : null);
  if (!el || !file || demo()) return;
  const i = el.dataset.sheet,
    text = drafts()["profile:resume"] ?? data.resume;
  const marks = i ? product.marks(session, Number(i), changed) : [];
  try {
    const r = await showPdf(el, file, marks, text);
    if (r && !i && !r.same && el.isConnected)
      el.insertAdjacentHTML(
        "afterend",
        '<p class="hint">The saved text was edited since this PDF was added. AI tools use the text, so check Edit text.</p>',
      );
  } catch (e) {
    // The text version stays in place.
    console.warn(e);
  }
}
function go(next) {
  set({ page: next });
  editing.clear();
  document.title = next + " · RayJobPrep";
  set({ query: "" });
  set({ filter: listFilter() });
  set({ sort: listSort(), shown: "", session: null });
  reset();
  render();
  main.scrollTop = 0;
  land();
}
// The clicked control is often gone after a page change. Start from the new page.
function land() {
  if (document.activeElement === document.body) main.focus();
}
const toolGroups = [
  ["Find and choose roles", [8, 6, 7]],
  ["Your profile", [0, 1]],
  ["Outreach", [3]],
];
function toolList() {
  return toolGroups
    .map(
      ([title, list]) =>
        `<section><h2>${title}</h2>${list
          .map((i) => {
            const [name, glyph, text] = agents[i];
            return `<button type="button" class="item" data-do="agent:${i}">${icon(glyph)}<span><b>${name}</b><p>${text}</p></span>${icon("chevron-right")}</button>`;
          })
          .join(
            "",
          )}${list.includes(8) ? `<button type="button" class="item" data-do="nav:Apply">${icon("rocket")}<span><b>Apply with Simplify</b><p>Get your job matches and apply to the ones you pick.</p></span>${icon("chevron-right")}</button>` : ""}</section>`,
    )
    .join("");
}
// Offers, interviews and screens come before routine follow-ups, unless they
// are still days away.
const stakes = ["Offer", "Interview", "Screening"];
const weight = (x) => {
  const i = stakes.indexOf(x.status);
  return when(x) === 2 ? 0 : i < 0 ? stakes.length : i;
};
const when = (x) => (x.due === day() ? 0 : x.due < day() ? 1 : 2);
const upcoming = () =>
  ["jobs", "people"]
    .flatMap((k) =>
      data[k]
        .filter((x) => x.due && !closed.includes(x.status))
        .map((x) => ({ ...x, k })),
    )
    .sort(
      (a, b) =>
        when(a) - when(b) ||
        weight(a) - weight(b) ||
        a.due.localeCompare(b.due),
    );
function agenda(list) {
  return list
    .map(
      (x, i) =>
        (i && when(x) === when(list[i - 1])
          ? ""
          : `<h3>${["Today", "Late", "Coming up"][when(x)]}</h3>`) +
        reminder(x),
    )
    .join("");
}
const lists = ["Applications", "Outreach"];
const boardView = () => lists.includes(page) && prefs().view[page] === "Board";
function listFilter() {
  const kept = lists.includes(page) && prefs().filter[page];
  return kept && (views[kept] || statuses(key()).includes(kept)) ? kept : "";
}
// Due reads best oldest first. Leave any order the user picked alone.
function listSort() {
  const kept = lists.includes(page) && prefs().sort[page];
  if (kept && columns(key()).some(([by]) => by === kept.by))
    return { by: kept.by, down: !!kept.down };
  return filter === "Due"
    ? { by: "due", down: false }
    : { by: "date", down: true };
}
// Comparing every record again for each row would be slow, so keep the result
// until something is saved.
let copies = {};
function dupes() {
  if (copies.data !== data || copies.revision !== revision)
    copies = { data, revision, found: duplicates(data.jobs) };
  return copies.found;
}
const product = createViews({
  esc,
  icon,
  btn,
  action,
  options,
  ago,
  data: () => data,
  connected: () => !!state.config.provider,
  running: (s) => running.has(s.id),
  queued: (s) => queue.includes(s),
  duplicate: (x) => dupes().get(x.id),
  dueLabel: (d) => dueLabel(d),
  link: (k, v) => link(k, v),
  statuses: (k) => statuses(k),
  isAbout: (s, k, x) => isAbout(s, k, x),
  sessionRow: (s) => sessionRow(s),
  known: (x) => duplicateOf({ ...x, id: "" }, data.jobs),
});
const research = createResearch({
  esc,
  icon,
  btn,
  markdown: (text, links) => markdown(text, links),
});
// The newest research with an answer about a company.
const researched = (name) =>
  data.history.find(
    (s) =>
      s.index === 7 &&
      s.messages[2] &&
      sameName(shared(s).role?.company ?? "") === sameName(name),
  );
function overview() {
  if (!data.jobs.length && !data.people.length) return welcome();
  const due = upcoming(),
    [today, missed] = [0, 1].map(
      (n) => due.filter((x) => when(x) === n).length,
    );
  const view = product.overview(due, agenda, Math.max(6, today));
  const [todo, need] = setup();
  const jobs = data.jobs.filter(applied),
    sent = data.people.filter((x) => x.status !== "Draft");
  return (
    heading(
      "Overview",
      today || missed
        ? [today && today + " due today", missed && missed + " late"]
            .filter(Boolean)
            .join(" · ")
        : due.length
          ? "Nothing due today. Your next step is " + date(due[0].due) + "."
          : "Nothing scheduled.",
      btn("edit:jobs", "Add application", "plus", "primary"),
      `<small>${date(day(), { weekday: "long", month: "long", day: "numeric" })}</small>`,
    ) +
    `<div class="split"><section class="today"><div class="row"><h2>Up next</h2>${view.hidden > 0 ? btn("due", "View all " + due.length, "", "link") : ""}</div>
 ${view.empty ? blank("calendar-check", "No upcoming tasks", "Add a next step date to an application or contact and it shows up here.") : ""}${view.today}</section>
 <div class="aside"><section><div class="row"><h2>Holding you back</h2></div>${view.stuck}</section>
 <section><div class="row"><h2>AI activity</h2>${data.history.length ? btn("nav:History", "View all", "", "link") : ""}</div>${view.ai}
 ${todo === "config" ? `<button type="button" class="link idle" data-do="config">${need}${icon("chevron-right")}</button>` : ""}</section></div></div>
 <div class="stats">${view.stats}</div>
 <section class="section"><div class="row"><h2>Activity</h2><select aria-label="Activity period" id="period">${options(["Last 7 days", "Last 14 days", "Last 30 days"], "Last " + range + " days")}</select></div>
 <div class="legend"><i></i>Applications<i></i>Outreach</div>${chart(jobs, sent)}</section>`
  );
}
// Job links often lack a scheme. Contact details may not be links at all.
const link = (k, v) => {
  const text = String(v ?? "").trim();
  if (/^https?:\/\//i.test(text)) return text;
  return k === "jobs" && /^[\w-]+(\.[\w-]+)+([/?#:]|$)/.test(text)
    ? "https://" + text
    : "";
};
const blank = (i, title, text, action = "") =>
  `<div class="empty">${icon(i, 28)}<b>${title}</b><p>${text}</p>${action}</div>`;
function welcome() {
  const path = [
    [
      "nav:Profile",
      "Add your resume",
      "The AI tools use it to tailor their advice.",
      data.resume,
    ],
    [
      "config",
      "Connect an AI agent",
      "Use the Claude Code, Codex or Gemini you already have.",
      state.config.provider,
    ],
    [
      "agent:8",
      "Find your first roles",
      "Let AI search the web for openings that fit your target role.",
      false,
    ],
  ];
  const next = path.findIndex((step) => !step[3]);
  return `<section class="welcome"><div><h1>Run your job search from one place</h1><p>Track applications and recruiter conversations, always see the next step, and get coaching from the AI agent you already use.</p><p>Everything is stored encrypted on this computer.</p>${btn("demo", "Explore sample data", "panels-top-left")}</div><div class="path"><h2>Get started</h2>${path.map(([action, title, text, done], i) => `<button type="button" data-do="${action}" class="${done ? "done" : i === next ? "next" : ""}"><i>${done ? icon("check", 12) : ""}</i><span><b>${title}</b><p>${text}</p></span>${done ? "<em>Done</em>" : icon("chevron-right")}</button>`).join("")}${btn("edit:jobs", "Or add a role yourself", "", "link")}</div></section>`;
}
// Setup runs from resume to agent to first role without going back to Overview.
const starting = () => !demo() && !data.jobs.length && !data.people.length;
function nextStep() {
  if (!starting()) return;
  if (!data.resume.trim()) return page === "Profile" || go("Profile");
  if (!state.config.provider) return configure();
  set({ agent: 8 });
  go("AI tools");
}
// Messages belong to the workspace they came from.
function forget() {
  waiting = [];
  hide();
}
const late = (d) => Math.round((Date.parse(day()) - Date.parse(d)) / 86400000);
const dueLabel = (d) =>
  d < day()
    ? `<em class="late">${late(d)}d late</em>`
    : d === day()
      ? '<em class="soon">Today</em>'
      : `<em>${d === day(1) ? "Tomorrow" : ago(d)}</em>`;
function reminder(x) {
  const title = x.next || "Follow up",
    at = `${x.k}:${x.id}`;
  return `<div class="line task"><button type="button" class="remind" data-do="edit:${at}">${icon(x.k === "jobs" ? "briefcase-business" : "send")}<span><b>${esc(title)}</b><p>${esc(x.company + " · " + x.name)}</p></span>${dueLabel(x.due)}</button>${x.k === "jobs" && ["Screening", "Interview"].includes(x.status) ? `<button type="button" class="link prepare" data-do="prepare:${at}" aria-label="Research ${esc(x.company)}">Research</button>` : ""}${when(x) < 2 ? action("snooze:" + at, "Move to tomorrow: " + title, "alarm-clock-plus") : ""}${action("done:" + at, "Mark done: " + title, "check")}</div>`;
}
function chart(...series) {
  const days = Array.from({ length: range }, (_, i) => day(i - range + 1));
  const counts = days.map((d) =>
    series.map((list) => list.filter((x) => x.date === d).length),
  );
  const step = Math.max(1, Math.ceil(Math.max(...counts.flat()) / 4));
  const total = (n) => counts.reduce((sum, c) => sum + c[n], 0);
  const spoken = counts
    .map(([a, b], i) => a + b && `${date(days[i])}: ${a} and ${b}`)
    .filter(Boolean)
    .join(". ");
  return `<div class="chart" role="img" aria-label="Last ${range} days: ${total(0)} applications and ${total(1)} outreach. ${spoken}">${[4, 3, 2, 1, 0].map((i) => `<div class="gridline" style="bottom:${25 * i}%"><span>${step * i}</span></div>`).join("")}${counts.map(([a, b], i) => `<div class="bars" title="${date(days[i])} · ${a} applications, ${b} outreach"><i style="height:${(25 * a) / step}%"></i><i style="height:${(25 * b) / step}%"></i><span>${range === 7 ? date(days[i], { weekday: "short" }) : i % Math.ceil(range / 7) ? "" : days[i].slice(-2)}</span></div>`).join("")}</div>`;
}
function reset() {
  picked.clear();
  set({ lastPick: null, limit: 200 });
}
const searchBox = (hint) =>
  `<label class="search">${icon("search")}<input id="search" type="search" aria-label="${hint}" placeholder="${hint}" value="${esc(query)}"></label>`;
const key = () => (page === "Applications" ? "jobs" : "people");
const statuses = (k) =>
  k === "jobs"
    ? [...steps, "Rejected", "Withdrawn", "Dismissed"]
    : ["Draft", "Sent", "Replied", "Meeting", "Closed"];
// Filters that are not a single status.
const views = {
  Active: (x) => active.includes(x.status),
  Submitted: applied,
  Contacted: (x) => x.status !== "Draft",
  Due: (x) => x.due && x.due <= day() && !closed.includes(x.status),
  "No next step": (x) => active.includes(x.status) && !x.due,
  Quiet: quiet,
  "Draft to send": unsent,
  Duplicates: (x) => dupes().has(x.id),
  "Reached screening": (x) => reached(x, "Screening"),
  "Reached interview": (x) => reached(x, "Interview"),
  "Reached offer": (x) => reached(x, "Offer"),
};
const matches = (x, name) =>
  !name || (views[name] ? views[name](x) : x.status === name);
function tracker() {
  const jobs = key() === "jobs";
  return (
    heading(
      page,
      jobs
        ? data.jobs.filter(applied).length +
            " applied · " +
            data.jobs.filter((x) => x.status === "Saved").length +
            " saved"
        : data.people.length +
            (data.people.length === 1 ? " contact" : " contacts"),
      (data[key()].length
        ? searchBox(
            jobs
              ? "Search role, company or notes"
              : "Search name, company or notes",
          )
        : "") +
        (jobs && data.jobs.length
          ? btn("agent:8", "Find roles", "search")
          : "") +
        (data[key()].length
          ? btn(
              "edit:" + key(),
              jobs ? "Add application" : "Add contact",
              "plus",
              "primary",
            )
          : ""),
    ) +
    `${data[key()].length ? `<div class="viewbar"><div class="tabs" role="group" aria-label="Filter">${tabs()}</div><div class="switch" role="group" aria-label="View">${["Table", "Board"].map((name) => `<button type="button" data-do="view:${name}" aria-pressed="${(name === "Board") === boardView()}">${name}</button>`).join("")}</div></div>` : ""}<div id="browse" class="${shown ? "paned" : ""}"><section id="rows" class="${boardView() ? "board" : "list"}">${rows()}</section><section id="pane" aria-label="Details">${pane()}</section></div>`
  );
}
const shownRecord = () => data[key()].find((x) => x.id === shown);
// A note being written survives moving to another record and back.
const typed = new Map();
function pane() {
  const x = shownRecord();
  return x ? product.details(key(), x, typed.get(x.id)) : "";
}
function drawPane() {
  if (!$("#pane")) return;
  if (!shownRecord()) set({ shown: "" });
  $("#browse").className = shown ? "paned" : "";
  $("#pane").innerHTML = pane();
  for (const el of document.querySelectorAll("#rows [aria-current]"))
    el.removeAttribute("aria-current");
  $(`#rows [data-do="show:${key()}:${shown}"]`)?.setAttribute(
    "aria-current",
    "true",
  );
}
function show(k, id) {
  const next = k === "jobs" ? "Applications" : "Outreach";
  if (page !== next) go(next);
  set({ shown: id });
  drawPane();
  $("#pane").scrollTop = 0;
  // On a narrow window the details replace the list, so start from them.
  if (!$("#rows").offsetWidth) {
    main.scrollTop = 0;
    $("#pane h2").focus();
  }
}
function closePane() {
  const id = shown;
  set({ shown: "" });
  drawPane();
  $(`#rows [data-do="show:${key()}:${id}"]`)?.focus();
}
function activityTabs() {
  return ["", ...Object.keys(product.activity)]
    .map((name) => [
      name,
      name
        ? data.history.filter(product.activity[name]).length
        : data.history.length,
    ])
    .filter(([name, n]) => n || name === filter)
    .map(
      ([name, n]) =>
        `<button type="button" data-do="filter:${name}" aria-pressed="${name === filter}">${name || "All"}<span>${n}</span></button>`,
    )
    .join("");
}
function tabs() {
  if (page === "History") return activityTabs();
  const list = data[key()];
  return [
    "",
    "Active",
    // The board already has a column for each status.
    ...(boardView() ? [] : statuses(key())),
    "Due",
    "No next step",
    "Quiet",
    "Draft to send",
    "Duplicates",
    // Reached from the Overview totals only.
    ...(/^(Reached|Submitted|Contacted)/.test(filter) ? [filter] : []),
  ]
    .map((name) => [name, list.filter((x) => matches(x, name)).length])
    .filter(([name, n]) => n || name === filter)
    .map(
      ([name, n]) =>
        `<button type="button" class="${views[name] && name !== "Active" ? "view" : ""}" data-do="filter:${name}" aria-pressed="${name === filter}">${name || "All"}<span>${n}</span></button>`,
    )
    .join("");
}
const columns = (k) => [
  ["name", k === "jobs" ? "Role" : "Contact"],
  ["company", "Company"],
  ["status", "Status"],
  ["date", "Date"],
  ["due", "Next step"],
];
function sorted(k, list) {
  const { by, down } = sort;
  const value = (x) =>
    by === "status"
      ? String(statuses(k).indexOf(x.status)).padStart(2, "0")
      : (x[by] || "").toLowerCase();
  return list.sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    // Records without a next step stay at the end either way.
    if (!x || !y) return !x - !y;
    return down ? y.localeCompare(x) : x.localeCompare(y);
  });
}
function found() {
  const k = key(),
    only = boardView() && !views[filter] ? "" : filter,
    text = query.toLowerCase();
  return sorted(
    k,
    data[k].filter(
      (x) =>
        matches(x, only) &&
        [
          x.name,
          x.company,
          x.notes,
          x.next,
          x.location,
          x.pay,
          x.channel,
          x.draft,
        ]
          .join(" ")
          .toLowerCase()
          .includes(text),
    ),
  );
}
function record(k, x) {
  const at = k + ":" + x.id,
    who = x.name + " at " + x.company;
  const edited = Object.keys(drafts()).some((name) =>
    name.startsWith("record:" + at + ":"),
  );
  const next = closed.includes(x.status)
    ? ""
    : (x.due ? dueLabel(x.due) : "") +
      (esc(x.next) ||
        (active.includes(x.status) && !x.due ? "<i>No next step</i>" : ""));
  return `<div class="line" role="listitem"><input type="checkbox" class="pick" data-pick="${x.id}" aria-label="Select ${esc(who)}" ${picked.has(x.id) ? "checked" : ""}><button type="button" class="record" data-do="show:${at}" ${shown === x.id ? 'aria-current="true"' : ""}><b>${k === "jobs" && dupes().has(x.id) ? `<span class="copy" title="Possible duplicate">${icon("copy", 14)}<span class="hide">Possible duplicate. </span></span>` : ""}${esc(x.name)}${edited ? ' <i class="edited">Unsaved edits</i>' : ""}</b><span>${esc(x.company)}${product.place(x) ? `<small class="where">${esc(product.place(x))}</small>` : ""}</span><span class="when"><span class="hide">Dated </span>${ago(x.date)}</span><span class="next">${next && '<span class="hide">Next step: </span>'}${next}</span></button><select class="status s-${esc(x.status).toLowerCase()}" data-status="${at}" aria-label="Status of ${esc(who)}">${options(statuses(k), x.status)}</select>${link(k, x.channel) ? `<button type="button" class="act open" data-do="open:${at}" aria-label="Open link for ${esc(who)}" title="${esc(link(k, x.channel))}">${icon("external-link")}</button>` : ""}${k === "jobs" && x.status === "Saved" && link(k, x.channel) ? action("apply:" + at, "Apply to " + who + " with Simplify", "sparkles") : ""}</div>`;
}
function rows() {
  const k = key();
  if (!data[k].length)
    return k === "jobs"
      ? blank(
          "briefcase-business",
          "No applications yet",
          "Let AI search for openings, or add a role yourself.",
          btn("agent:8", "Find roles", "search", "primary") +
            btn("edit:jobs", "Add application", "plus"),
        )
      : blank(
          "send",
          "No contacts yet",
          "Log a recruiter or referral message and set a follow-up date.",
          btn("edit:people", "Add contact", "plus", "primary"),
        );
  const list = found();
  // Bulk actions only ever touch records that are on screen to be seen.
  const visible = new Set(list.map((x) => x.id));
  for (const id of picked) if (!visible.has(id)) picked.delete(id);
  if (!list.length)
    return blank(
      "search",
      "No matches",
      "Try another search or status.",
      btn("clear", "Clear filters"),
    );
  if (boardView()) return product.board(k, list, shown);
  const all = `<input type="checkbox" class="pick" data-pick="all" aria-label="Select all ${list.length}" ${picked.size ? "checked" : ""}>`;
  const head = picked.size
    ? `<div class="bulk">${all}<b>${picked.size} selected</b>${bulkMenu("status", "Set status", statuses(k))}${bulkMenu("due", "Set next step date", Object.keys(soon))}${k === "jobs" ? btn("compareAll", "Compare with resume") : ""}${btn("removeAll", "Delete", "trash", "danger")}${btn("unpick", "Clear", "", "link")}</div>`
    : `<div class="labels">${all}${columns(k)
        .map(
          ([by, label]) =>
            `<button type="button" class="link" data-do="sort:${by}" aria-label="Sort by ${label}${sort.by === by ? (sort.down ? ", now descending" : ", now ascending") : ""}">${label}${sort.by === by ? icon(sort.down ? "arrow-down" : "arrow-up", 13) : ""}</button>`,
        )
        .join("")}</div>`;
  return (
    head +
    '<div role="list">' +
    list
      .slice(0, limit)
      .map((x) => record(k, x))
      .join("") +
    "</div>" +
    (list.length > limit
      ? btn("more", `Show more (${list.length - limit} left)`, "", "link more")
      : "")
  );
}
const bulkMenu = (name, label, list) =>
  `<select data-bulk="${name}" aria-label="${label}"><option value="">${label}</option>${options(list)}</select>`;
const soon = {
  Tomorrow: () => day(1),
  "In 3 days": () => day(3),
  "In a week": () => day(7),
  "No date": () => "",
};
// Redraw the list without losing the keyboard position.
function redraw() {
  const restore = hold($("#rows").parentElement);
  if ($(".tabs")) $(".tabs").innerHTML = tabs();
  $("#rows").innerHTML = page === "History" ? sessions() : rows();
  drawPane();
  const box = $('[data-pick="all"]');
  if (box) box.indeterminate = picked.size && picked.size < found().length;
  restore();
}
function pick(id, range) {
  const ids = found().map((x) => x.id);
  if (id === "all") {
    const on = !picked.size;
    picked.clear();
    if (on) ids.forEach((x) => picked.add(x));
  } else {
    const on = !picked.has(id);
    const [a, b] = [ids.indexOf(lastPick), ids.indexOf(id)];
    const span =
      range && a >= 0 ? ids.slice(Math.min(a, b), Math.max(a, b) + 1) : [id];
    for (const x of span) picked[on ? "add" : "delete"](x);
    set({ lastPick: id });
  }
  redraw();
  say(picked.size + " selected");
}
// Change records and offer to put back exactly the fields that changed.
function change(list, edits, message, more = []) {
  const store = drafts(),
    unsaved = {};
  const before = list.map((x) => {
    const old = { ...x },
      next = edits(x);
    const at = `record:${data.jobs.includes(x) ? "jobs" : "people"}:${x.id}:`;
    // An older unsaved edit of the same field would undo this change later.
    for (const name of [
      ...Object.keys(next),
      ...(next.status ? ["date"] : []),
    ]) {
      if (store[at + name] === undefined) continue;
      unsaved[at + name] = store[at + name];
      delete store[at + name];
    }
    update(x, next);
    const changed = Object.keys(x).filter((name) => x[name] !== old[name]);
    return () => {
      for (const name of changed)
        if (name in old) x[name] = old[name];
        else delete x[name];
    };
  });
  const show = () => {
    const top = $("#pane")?.scrollTop;
    save();
    render();
    if ($("#pane")) $("#pane").scrollTop = top;
    if (dialog.open && dialog.className === "due") allDue();
  };
  show();
  toast(message, [
    [
      "Undo",
      () => {
        for (const back of before) back();
        Object.assign(store, unsaved);
        show();
      },
    ],
    ...more,
  ]);
}
const followUp = (list) => [
  "Follow up in a week",
  () =>
    change(
      list,
      (x) => ({ due: day(7), next: x.next || "Follow up" }),
      "Follow-up set for " + date(day(7)),
    ),
];
const many = (list) =>
  list.length === 1 ? list[0].company : list.length + " records";
function remove(k, list) {
  const ids = new Set(list);
  const store = data,
    kept = { ...drafts() },
    gone = [];
  store[k] = store[k].filter((x, i) => !ids.has(x.id) || !gone.push([i, x]));
  // Contacts stay, without a link to a role that is gone.
  const links = (k === "jobs" ? store.people : [])
    .filter((x) => ids.has(x.job))
    .map((x) => [x, x.job]);
  for (const [x] of links) x.job = "";
  for (const id of ids) {
    dropDrafts(`record:${k}:${id}:`);
    delete drafts()["reply:" + id];
  }
  const lost = Object.keys(kept).filter((name) => !(name in drafts()));
  if (k === "history") {
    set({ session: null, page: "History" });
  }
  picked.clear();
  commit();
  toast(
    gone.length === 1 ? "Deleted" : gone.length + " records deleted",
    [
      [
        "Undo",
        () => {
          for (const [i, x] of gone) store[k].splice(i, 0, x);
          for (const [x, job] of links) x.job ||= job;
          for (const name of lost) (store.drafts ??= {})[name] = kept[name];
          save();
          render();
        },
      ],
    ],
    20000,
  );
}
function nameOf(k, id) {
  const x = data[k].find((x) => x.id === id);
  return x.title ?? x.name + " at " + x.company;
}
function confirmRemove(k, ids) {
  const noun = { jobs: "application", people: "contact", history: "session" }[
    k
  ];
  modal(
    ids.length === 1
      ? "Delete this " + noun + "?"
      : `Delete ${ids.length} ${noun}s?`,
    `<p>${ids.length === 1 ? `<b>${esc(nameOf(k, ids[0]))}</b><br>` : ""}${k === "history" ? "The whole conversation is removed." : "Notes and next steps are removed too. AI sessions about it stay in History."} You can undo this for 20 seconds.</p>`,
    () => remove(k, ids),
    "Delete",
  );
  const button = dialog.querySelector("footer .primary");
  button.classList.add("remove");
  button.focus();
}
function setStatus(list, status) {
  const dated = list.some((x) => sends(x.status, status));
  change(
    list,
    (x) => ({ status, ...(sends(x.status, status) ? { date: day() } : {}) }),
    many(list) + " moved to " + status + (dated ? ", dated today" : ""),
    dated && list.every((x) => !x.due) ? [followUp(list)] : [],
  );
}
function modal(title, html, submit, label = "Save", extra = "") {
  const again = dialog.open;
  dialog.className = "";
  dialog.setAttribute("aria-label", title);
  dialog.innerHTML = `<form><div class="row"><h2>${esc(title)}</h2>${action("close", "Close", "x")}</div><div class="body" tabindex="-1">${html}</div>${submit ? `<footer>${extra || btn("close", "Cancel")}<button class="primary">${label}</button></footer>` : ""}</form>`;
  dialog.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    if (submit) await submit(Object.fromEntries(new FormData(e.target)));
  };
  dialog.showModal();
  if (again) $("dialog .body").focus();
}
// Outreach sessions started from a contact begin with "Name at Company".
const isAbout = (s, k, x) =>
  k === "jobs"
    ? linked(s, x)
    : s.person
      ? s.person === x.id
      : s.index === 3 &&
        shared(s).input.startsWith(x.name + " at " + x.company + "\n");
function about(k, x) {
  const list = data.history.filter((s) => isAbout(s, k, x)).slice(0, 3);
  return list.length
    ? `<section class="about"><h3>AI sessions</h3>${list.map(sessionRow).join("")}</section>`
    : "";
}
function edit(k, id, fresh = {}) {
  const jobs = k === "jobs",
    record = data[k].find((r) => r.id === id),
    draft = `record:${k}:${id || "new"}:`,
    kept = Object.keys(drafts()).filter((name) => name.startsWith(draft)),
    x = { ...record };
  for (const name of kept) x[name.slice(draft.length)] = drafts()[name];
  for (const [name, text] of Object.entries(fresh))
    x[name] = [name === "notes" && x.notes, text].filter(Boolean).join("\n\n");
  modal(
    record
      ? record.name + " · " + record.company
      : "Add " + (jobs ? "application" : "contact"),
    '<div class="pair">' +
      field(
        jobs ? "Role" : "Contact name",
        "name",
        x.name,
        "text",
        (id ? "" : "autofocus ") + 'required pattern=".*\\S.*"',
      ) +
      field(
        "Company",
        "company",
        x.company,
        "text",
        'required pattern=".*\\S.*"',
      ) +
      "</div>" +
      '<div id="copies"></div>' +
      (jobs
        ? '<div class="pair">' +
          field("Location", "location", x.location) +
          field("Pay", "pay", x.pay) +
          "</div>"
        : `<label>Application (optional)<select name="job"><option value="">None</option>${data.jobs.map((j) => `<option value="${j.id}" ${x.job === j.id ? "selected" : ""}>${esc(j.name + " · " + j.company)}</option>`).join("")}</select></label>`) +
      '<div class="pair">' +
      select(
        "Status",
        "status",
        statuses(k),
        x.status ||
          (statuses(k).includes(filter) ? filter : jobs ? "Saved" : "Sent"),
      ) +
      field(
        jobs ? "Applied or saved on" : "Sent or drafted on",
        "date",
        x.date || day(),
        "date",
        "required",
      ) +
      "</div>" +
      '<div class="pair">' +
      field("Next step", "next", x.next) +
      field("Next step date", "due", x.due, "date") +
      '<div class="soon-dates">' +
      Object.keys(soon)
        .map((name) => btn("soon:" + name, name, "", "link"))
        .join("") +
      "</div></div>" +
      '<div class="with">' +
      field(
        jobs ? "Job link (optional)" : "Channel or contact details",
        "channel",
        x.channel,
      ) +
      (jobs ? btn("open:jobs", "Open", "external-link") : "") +
      "</div>" +
      (jobs
        ? `<div class="simplify">${btn("apply:jobs", "Apply with Simplify", "sparkles")}<p>Saves this role, fills in the application and asks you to approve the answers. ${btn("simplify:jobs", "Open in my everyday Chrome instead", "", "link")}</p></div>`
        : "") +
      (record ? about(k, record) : "") +
      area(jobs ? "Job description and notes" : "Notes", "notes", x.notes) +
      (jobs ? "" : area("Message draft", "draft", x.draft)),
    () => {
      keep(k, id);
      commit();
    },
    "Save",
    id
      ? btn("delete:" + k + ":" + id, "Delete", "trash", "danger") +
          '<span class="spacer"></span>' +
          btn(
            "prep:" + k + ":" + id,
            jobs ? "Save & research company" : "Save & draft message",
            "sparkles",
          )
      : "",
  );
  dialog.className = "sheet";
  dialog
    .querySelector("h2")
    .insertAdjacentHTML(
      "afterend",
      `<div id="edited" ${kept.length ? "" : "hidden"}>Unsaved edits${btn(`discard:${k}:${id || ""}`, "Discard", "", "link")}</div>`,
    );
  if (id) dialog.querySelector(".body").focus();
  const form = dialog.querySelector("form");
  form.id = "record";
  form.dataset.draft = draft;
  const { status, date } = form.elements;
  const prepare = dialog.querySelector('[data-do^="prep:jobs"]');
  // Simplify only helps before an application is sent.
  const apply = () => {
    if (jobs) $(".simplify").hidden = status.value !== "Saved";
    if (prepare) prepare.hidden = closed.includes(status.value);
  };
  const warn = () => {
    const value = (name) => form.elements[name].value;
    const other = duplicateOf(
      {
        id,
        name: value("name"),
        company: value("company"),
        channel: value("channel"),
      },
      data.jobs,
    );
    $("#copies").innerHTML = other
      ? `<div class="notice warn">You may already have this: ${esc(other.name)} at ${esc(other.company)}, ${esc(other.status.toLowerCase())} ${ago(other.date)}.${btn("other:" + other.id, "View")}</div>`
      : "";
  };
  if (jobs) {
    for (const name of ["name", "company", "channel"])
      form.elements[name].addEventListener("input", warn);
    warn();
  }
  const [first, dated] = [record?.status, record?.date];
  status.onchange = () => {
    // Suggest today once it is sent, unless the date was already edited.
    if (id && [dated, day()].includes(date.value)) {
      date.value = sends(first, status.value) ? day() : dated;
      if (date.value !== dated || drafts()[draft + "date"])
        keepDraft(draft + "date", date.value);
    }
    apply();
  };
  apply();
}
// Save the open form and return the stored record.
function keep(k, id) {
  const form = dialog.querySelector("form");
  const v = Object.fromEntries(new FormData(form));
  v.channel = link(k, v.channel) || v.channel;
  let x = data[k].find((r) => r.id === id);
  if (x) update(x, v);
  else data[k].unshift((x = update({ id: uuid() }, v)));
  dropDrafts(form.dataset.draft);
  return x;
}
// Only the person applying knows whether the form went through.
function askSubmitted(x) {
  modal(
    "Did you submit to " + x.company + "?",
    `<p>${esc(x.name)}. RayJobPrep cannot see what happens in Chrome. Answer once the employer confirms.</p>` +
      field("Submitted on", "date", day(), "date", `required max="${day()}"`) +
      (x.due > day()
        ? ""
        : '<label class="check"><input type="checkbox" name="follow" checked>Remind me to follow up in a week</label>'),
    (v) => {
      dialog.close();
      change(
        [x],
        () => ({
          status: "Applied",
          date: v.date,
          ...(v.follow ? { due: day(7), next: "Follow up" } : {}),
        }),
        x.company + " moved to Applied",
      );
    },
    "Yes, submitted",
    btn("dismiss-role:" + x.id, "Not applying", "", "danger") +
      '<span class="spacer"></span>' +
      btn("close", "Not yet"),
  );
}
function askSent(x) {
  modal(
    "Mark as sent to " + x.name + "?",
    "<p>The message moves from the draft to the contact history.</p>" +
      '<div class="pair">' +
      field("Sent on", "date", day(), "date", `required max="${day()}"`) +
      field(
        "Follow up on (optional)",
        "due",
        x.due > day() ? x.due : day(7),
        "date",
      ) +
      "</div>",
    (v) => {
      dialog.close();
      change(
        [x],
        () => ({
          date: v.date,
          due: v.due,
          next: v.due ? x.next || "Follow up" : "",
          // A first message changes the status, which records the text too.
          ...(x.status === "Draft"
            ? { status: "Sent" }
            : {
                ...logged(x, { at: v.date, note: x.draft.trim() }),
                draft: "",
              }),
        }),
        "Marked as sent to " + x.name,
      );
    },
    "Mark as sent",
  );
}
function dismissRole(x) {
  const inList = page === "Applications",
    ids = inList ? found().map((x) => x.id) : [],
    at = ids.indexOf(x.id);
  setStatus([x], "Dismissed");
  if (at < 0) return;
  // Carry on down the list when this role drops out of it.
  const next = filter === "Saved" ? (ids[at + 1] ?? ids[at - 1]) : x.id;
  if (shown) {
    set({ shown: next ?? "" });
    drawPane();
  }
  $(`#rows [data-do="show:jobs:${next}"]`)?.focus();
}
// Open a tool with a record already chosen.
function start(tool, job, text) {
  set({ agent: tool });
  // Text about one company must not be sent with another.
  if (tool === 7 && drafts()["role:7"] !== job) delete drafts()["tool:7"];
  if (job) drafts()["role:" + tool] = job;
  else delete drafts()["role:" + tool];
  if (text !== undefined) drafts()["tool:" + tool] = text;
  save();
  go("AI tools");
}
function write(x) {
  const unfinished = drafts()["tool:3"],
    s = researched(x.company),
    known = s && facts(s.messages[2], x.company),
    text =
      x.name +
      " at " +
      x.company +
      "\n" +
      (x.notes || "") +
      (known
        ? `\n\nAbout ${x.company}, from AI research on ${date(s.date, { month: "long", day: "numeric", year: "numeric" })}:\n${known}`
        : "");
  start(3, data.jobs.some((j) => j.id === x.job) && x.job, text);
  if (unfinished?.trim() && unfinished !== text)
    toast(
      "Replaced the unfinished text from before",
      undoable(() => (drafts()["tool:3"] = unfinished)),
    );
}
function palette() {
  dialog.className = "palette";
  dialog.setAttribute("aria-label", "Search");
  dialog.innerHTML = `<label class="search">${icon("search")}<input id="find" role="combobox" aria-expanded="true" aria-controls="results" aria-label="Search records and commands" placeholder="Search records or type a command" autocomplete="off"></label><div id="results" role="listbox" aria-label="Results"></div><footer><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>${shortcut("F")}</kbd> search this list</span><span><kbd>${shortcut("N")}</kbd> new record</span><span><kbd>E</kbd> edit, <kbd>X</kbd> dismiss in a list</span></footer>`;
  dialog.showModal();
  results("");
}
const commands = () => [
  ["edit:jobs", "Add application", "plus"],
  ["edit:people", "Add contact", "plus"],
  ...nav.map(([name, i]) => ["nav:" + name, "Go to " + name, i]),
  ...agents
    .map(([name, i], j) => ["agent:" + j, name, i, "AI tool"])
    .filter((_, j) => !retired.includes(j)),
  ["linkedin", "Open my LinkedIn", "external-link"],
  ["config", "Choose AI agent", "cpu"],
  ["backup", "Local data and backups", "database"],
  ["demo", demo() ? "Exit sample data" : "Open sample data", "panels-top-left"],
];
function results(text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const records = ["jobs", "people"].flatMap((k) =>
    data[k].map((x) => [
      `show:${k}:${x.id}`,
      x.name + " · " + x.company,
      k === "jobs" ? "briefcase-business" : "send",
      x.status + " · " + ago(x.date),
      x.notes + " " + x.next,
    ]),
  );
  const sessions = data.history.map((s) => [
    "session:" + s.id,
    s.title,
    agents[s.index][1],
    ago(s.date),
  ]);
  const found = [...commands(), ...(text ? [...records, ...sessions] : [])]
    .filter((item) =>
      words.every((w) =>
        [item[1], item[3], item[4]].join(" ").toLowerCase().includes(w),
      ),
    )
    .slice(0, 30);
  $("#results").innerHTML =
    found
      .map(
        ([name, label, i, hint], n) =>
          `<button type="button" role="option" tabindex="-1" id="result${n}" aria-selected="${!n}" data-do="${esc(name)}">${icon(i)}<span>${esc(label)}</span><small>${esc(hint)}</small></button>`,
      )
      .join("") || "<p>No matches.</p>";
  $("#find").setAttribute(
    "aria-activedescendant",
    found.length ? "result0" : "",
  );
  $("#find").setAttribute("aria-expanded", String(found.length > 0));
  if (text) say(found.length ? found.length + " results" : "No matches");
}
function moveResult(step) {
  const list = [...$("#results").querySelectorAll("button")];
  const at = list.findIndex((el) => el.ariaSelected === "true");
  const next = list[(at + step + list.length) % list.length];
  if (!next) return;
  list[at].ariaSelected = "false";
  next.ariaSelected = "true";
  next.scrollIntoView({ block: "nearest" });
  $("#find").setAttribute("aria-activedescendant", next.id);
}
function allDue() {
  modal(
    "Next steps",
    `<div>${agenda(upcoming()) || "<p>Add a next step date to any record to see it here.</p>"}</div>`,
  );
  dialog.className = "due";
}
function commit() {
  hide();
  dialog.className = "";
  dialog.close();
  save();
  render();
}

async function configure() {
  modal(
    "AI agent",
    '<div id="found"><span class="spin"></span>Looking for installed agents…</div>',
  );
  const list = await api.agents();
  if (!dialog.open || !$("#found")) return;
  const ready = (a) => a.installed && a.signedIn;
  const current =
    list.find((a) => a.name === state.config.provider) ||
    list.find(ready) ||
    list[0];
  modal(
    "AI agent",
    "<p>RayJobPrep runs the agent you already have on this computer, with your own account. Your resume, job notes and messages are sent to that provider when you start a session.</p>" +
      '<div class="providers">' +
      list
        .map(
          (a) =>
            `<div class="provider"><label><input type="radio" name="provider" value="${a.name}" ${a === current ? "checked" : ""}><span><b>${a.name}</b><p>${ready(a) ? "Configured" : a.installed ? "Not signed in. Run this in a terminal:" : "Not installed. Run this in a terminal:"}</p></span></label>${ready(a) ? "" : `<div class="command"><code>${esc(a.installed ? a.login : a.install)}</code>${action("command", "Copy " + a.name + " command", "copy")}</div>`}</div>`,
        )
        .join("") +
      '</div><div id="models"></div><div class="test">' +
      btn("testAgent", "Test connection", "plug-zap") +
      btn("config", "Check again", "refresh-cw") +
      '<p id="connection" role="status"></p></div><p>The test sends one short prompt with none of your data. It may count toward your usage.</p>',
    (v) => {
      if (!ready(list.find((a) => a.name === v.provider)))
        return toast("Set up " + v.provider + " first, then check again.");
      state.config = { provider: v.provider, model: v.model };
      commit();
      toast(agentName(state.config) + " selected");
      if (["Overview", "Profile"].includes(page)) nextStep();
    },
    "Use agent",
  );
  const showModels = () => {
    const a = list.find(
      (a) => a.name === $("dialog [name=provider]:checked").value,
    );
    $('[data-do="testAgent"]').disabled = !ready(a);
    $("#connection").textContent = "";
    const now = a.name === state.config.provider ? state.config.model : "";
    const models = a.models.map((m, i) => [
      m.id,
      m.name + (i ? "" : ", suggested"),
    ]);
    if (now && !models.some(([id]) => id === now))
      models.unshift([now, modelName(now)]);
    // Only when the agent cannot say which models it has.
    if (!models.length) models.push(["", "Chosen by " + a.name]);
    $("#models").innerHTML =
      `<label>Model<select name="model">${models.map(([id, name]) => `<option value="${esc(id)}" ${id === now ? "selected" : ""}>${esc(name)}</option>`).join("")}</select></label>`;
  };
  $(".providers").onchange = showModels;
  $("#models").onchange = () => ($("#connection").textContent = "");
  showModels();
}
async function testAgent(button) {
  const form = button.form;
  const status = $("#connection");
  const { provider, model } = Object.fromEntries(new FormData(form));
  const config = { provider, model };
  const id = uuid();
  const stop = () => api.cancel(id);
  dialog.addEventListener("close", stop, { once: true });
  const controls = [
    ...form.querySelectorAll('input,select,button:not([data-do="close"])'),
  ];
  controls.forEach((el) => (el.disabled = true));
  status.textContent = "Checking " + agentName(config) + "… Close to stop.";
  try {
    const answer = await api.model(config, id, [
      { role: "system", content: "This is a connectivity check." },
      { role: "user", content: "Reply with OK." },
    ]);
    status.textContent = answer.error
      ? "Connection failed. " + answer.error.slice(0, 300)
      : agentName(config) + " responded successfully.";
  } catch {
    status.textContent = "Connection failed. Check your CLI and sign-in.";
  } finally {
    dialog.removeEventListener("close", stop);
    controls.forEach((el) => (el.disabled = false));
    if (button.isConnected && dialog.open) button.focus();
  }
}
const words = (text) => text.split(/\s+/).filter(Boolean).length;
const profileFields = ["target", "resume", "profile", "linkedin"];
// Long text is shown as a page until someone wants to edit it.
function paper(label, name, value, hint) {
  const shown = value.trim() && !editing.has(name);
  return `<div class="doc"><div class="row"><label for="text-${name}">${label}</label>${value.trim() ? btn("editText:" + name, shown ? "Edit text" : "Preview", shown ? "pencil" : "eye", "link") : ""}</div>${shown ? `<div class="desk" ${name === "resume" ? 'data-sheet=""' : ""} tabindex="0" role="region" aria-label="${label} preview"><div class="paper">${readable(value, esc)}</div></div>` : ""}<textarea id="text-${name}" name="${name}" placeholder="${esc(hint)}" ${shown ? "hidden" : ""}>${esc(value)}</textarea></div>`;
}
const linkedinHelp = () =>
  `<div class="steps">${btn("linkedin", "Open my LinkedIn in Chrome", "external-link")}<p>On your profile, choose <b>Resources</b> or <b>More</b>, then <b>Save to PDF</b>. Import that file here, or copy and paste the text.</p></div>`;
const unsavedProfile = () =>
  profileFields.some(
    (name) =>
      (drafts()["profile:" + name] ?? data[name] ?? "") !== (data[name] ?? ""),
  );
function profile() {
  const value = (name) => drafts()["profile:" + name] ?? data[name] ?? "";
  return (
    heading(
      "Profile",
      starting()
        ? "Step 1 of 3. Add your resume, then connect an AI agent and find roles."
        : "Your AI tools start from this. It is only sent when you start a session.",
    ) +
    `<form id="profile" class="stack"><div class="pair"><div class="source">${paper("Resume", "resume", value("resume"), "Paste your resume or import a file.")}<div class="row"><small data-count="resume"></small>${btn("copyResume", "Copy", "copy", "link")}</div>${upload("resume", "resume")}</div>
 <div class="source">${field("Target role", "target", value("target"), "text", 'placeholder="For example, Senior Backend Engineer"')}${field("LinkedIn link", "linkedin", value("linkedin"), "text", 'placeholder="linkedin.com/in/your-name"')}${paper("LinkedIn profile", "profile", value("profile"), "Paste your headline, About section and experience.")}<div class="row"><small data-count="profile"></small></div>${upload("profile", "LinkedIn PDF")}${linkedinHelp()}</div></div>
 <footer>${btn("answers", "Saved answers (" + (data.answers?.length || 0) + ")", "list-checks")}<span id="saved" role="status"></span>${btn("revert", "Discard changes", "", "link")}<button class="primary">${starting() ? "Save and continue" : "Save profile"}</button></footer></form>`
  );
}
function profileState() {
  if (!$("#profile")) return;
  const unsaved = unsavedProfile();
  $("#saved").textContent = unsaved
    ? "Unsaved changes. AI tools still use the last saved version."
    : "Saved";
  $("#saved").className = unsaved ? "unsaved" : "";
  $('[data-do="revert"]').hidden = !unsaved;
  for (const el of document.querySelectorAll("[data-count]")) {
    const n = words($("#profile").elements[el.dataset.count].value);
    el.textContent = n + (n === 1 ? " word" : " words");
  }
}
function upload(into, name) {
  return `<label class="drop">${icon("upload")}<span><b>Import ${name}</b> or drop it here. PDF, DOCX, TXT or MD.</span><input ${into === "profile" ? "" : 'id="file"'} data-into="${into}" type="file" accept=".pdf,.docx,.txt,.md"></label>`;
}

function tools() {
  if (agent === null)
    return (
      heading("AI tools", "Each session runs in your own AI agent.") +
      setupNotice() +
      `<div class="split"><div class="goals">${toolList()}</div><section><div class="row"><h2>Recent sessions</h2>${data.history.length > 5 ? btn("nav:History", "View all", "", "link") : ""}</div>${data.history.slice(0, 5).map(sessionRow).join("") || "<p>Finished sessions appear here so you can pick them up again.</p>"}</section></div>`
    );
  const [title, , desc, label, action] = agents[agent];
  const role = drafts()["role:" + agent];
  return (
    heading(
      title,
      desc,
      "",
      btn("nav:AI tools", "All tools", "arrow-left", "link"),
    ) +
    setupNotice(agent === 0 || webTools.includes(agent)) +
    `<form id="run" class="stack source${agent === 8 ? " short" : ""}">
 ${agent === 8 ? (data.target ? "" : field("Target role", "target", "", "text", 'required placeholder="For example, Senior Backend Engineer"')) : `<label>${agent === 3 ? "Related application (optional)" : "Application"}<select name="role"><option value="">${agent > 5 ? "Choose a role" : "None, use my target role"}${agent < 6 && data.target ? ": " + esc(data.target) : ""}</option>${data.jobs.map((j) => `<option value="${j.id}" ${role === j.id ? "selected" : ""}>${esc(j.name + " · " + j.company)}</option>`).join("")}</select></label>`}
 ${agent === 1 ? linkedinHelp() : ""}
 ${(agent < 2 ? paper : area)(label, "input", toolText(role), hints[agent])}
 ${agent < 2 ? upload("input", agent ? "LinkedIn PDF" : "resume") : ""}
 ${agent < 2 && !data[profileFields[agent + 1]] ? '<label class="check"><input type="checkbox" name="keep" checked>Save this to my profile for the other tools</label>' : ""}
 ${sent(role)}
 <footer><button type="button" class="link" data-do="config">${icon("cpu")}<span id="modelName">${esc(agentName(state.config))}</span></button><button class="primary">${action}</button></footer></form>`
  );
}
function toolText(role) {
  const kept = drafts()["tool:" + agent];
  if (kept !== undefined) return kept;
  if (agent === 0) return data.resume;
  if (agent === 1) return data.profile;
  if (agent === 7) return data.jobs.find((j) => j.id === role)?.notes ?? "";
  // Searches are repeated, so start from the last one.
  const last = agent === 8 && data.history.find((s) => s.index === 8);
  return last ? shared(last).input : "";
}
const hints = [
  "Paste your resume or import a file.",
  "Paste your headline, About section and experience.",
  "For example: behavioral questions about leading a migration",
  "Who are you writing to, and why them? A shared contact, a talk or a project helps.",
  "For example: 45 minute system design round with the platform team",
  "Paste the transcript of a mock system design interview.",
  "For example: is my Kubernetes experience enough?",
  "Paste the job posting, or leave this empty to research the company only.",
  "For example: remote in the US or hybrid in Austin, $150k or more, no agencies",
];
// Exactly what leaves this computer, so nobody has to guess.
function sent(id) {
  const job = data.jobs.find((j) => j.id === id);
  const who = job && job.name + " at " + job.company;
  const web = webTools.includes(agent);
  // Each item is the text, its mark, and an optional way to fix it.
  const items = [
    [
      agent === 7
        ? "The text above. It may include your own notes, so remove anything private"
        : "The text above",
      "check",
    ],
    ...(web
      ? [
          agent === 7
            ? job
              ? [who, "check"]
              : ["No role chosen yet", "missing"]
            : [
                "Target role" + (data.target ? ": " + data.target : ""),
                "check",
              ],
          ["Your agent searches the web with this", "search"],
          ["Not sent: your resume, LinkedIn text and contacts", "minus"],
        ]
      : []),
    ...(web
      ? []
      : [
          data.target
            ? ["Target role: " + data.target, "check"]
            : [
                "No target role yet",
                "missing",
                btn("nav:Profile", "Add it", "", "link"),
              ],
          !job
            ? ["No application selected", "minus"]
            : job.notes?.trim()
              ? [
                  who + ", with " + words(job.notes) + " words of notes",
                  "check",
                ]
              : [
                  who + " has no job description, so advice will be general",
                  "missing",
                  btn("edit:jobs:" + id, "Add it", "", "link"),
                ],
        ]),
    ...(agent === 0 || agent === 5 || web
      ? []
      : [
          data.resume
            ? ["Saved resume, " + words(data.resume) + " words", "check"]
            : [
                "No saved resume yet",
                "missing",
                btn("nav:Profile", "Add it", "", "link"),
              ],
        ]),
  ];
  return `<section class="sent"><h2>Sent to your agent when you start</h2><ul>${items.map(([text, mark, fix = ""]) => `<li class="${mark === "search" ? "minus" : mark}">${icon(mark === "missing" ? "circle-exclamation-point" : mark, 14)}<span>${esc(text)}</span>${fix}</li>`).join("")}</ul><details><summary>Instructions for this tool</summary><p>${esc(prompt(agent, "", null, data)[0].content)}</p></details></section>`;
}
// What is missing before the tools can give useful answers.
function setup(own) {
  return !state.config.provider
    ? ["config", "Connect an AI agent to use the AI tools", "Connect agent"]
    : !data.resume && !own
      ? [
          "nav:Profile",
          "Add your resume so the AI tools can tailor their advice",
          "Add resume",
        ]
      : unsavedProfile()
        ? [
            "profile",
            "Your profile has unsaved changes. Tools use the last saved version",
            "Review changes",
          ]
        : [];
}
function setupNotice(own) {
  const [todo, text, label] = setup(own);
  return todo
    ? `<div class="notice">${text}.${btn(todo === "profile" ? "nav:Profile" : todo, label)}</div>`
    : "";
}
// Sample sessions have no agent behind them.
const sessionAgent = (s) =>
  s.config.provider ? agentName(s.config) : "Example";
const shared = (s) => JSON.parse(s.messages[1].content);
// The start of the newest answer says more than the tool and agent names.
function gist(s) {
  const { role, target } = shared(s);
  if (running.has(s.id)) return "Waiting for " + s.config.provider;
  if (queue.includes(s)) return "Starts when the ones before it finish";
  if (s.error && s.error !== "Stopped") return s.error;
  const answer = s.messages.findLast((m) => m.role === "assistant")?.content;
  return (
    answer
      ?.slice(0, 400)
      .replace(/[*_#`>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim() ||
    role?.title ||
    target
  );
}
function sessionRow(s, grouped) {
  const open = openSuggestions(s).length;
  const [name, tone] = running.has(s.id)
    ? ["In progress", "s-running"]
    : queue.includes(s)
      ? ["Queued", ""]
      : s.error === "Stopped"
        ? ["Stopped", ""]
        : s.error
          ? ["Needs attention", "soon"]
          : unseen.has(s.id)
            ? ["New", "s-offer"]
            : open
              ? [open + " to review", "soon"]
              : [];
  return `<button type="button" class="item ${grouped === true ? "remind" : "clip"}" data-do="session:${s.id}">${icon(agents[s.index][1])}<span><b>${esc(s.title)}</b><p>${esc(gist(s))}</p></span>${name ? `<em class="${tone}">${name}</em>` : ""}${grouped === true && late(s.date) < 2 ? "" : `<small>${ago(s.date)}</small>`}</button>`;
}
const period = (d) =>
  late(d) < 2
    ? ago(d)
    : late(d) < 7
      ? "Last 7 days"
      : date(d, { month: "long", year: "numeric" });
function sessions() {
  const text = query.toLowerCase();
  const list = data.history.filter(
    (s) =>
      (!filter || product.activity[filter](s)) &&
      [s.title, ...s.messages.slice(1).map((m) => m.content)]
        .join(" ")
        .toLowerCase()
        .includes(text),
  );
  return list.length
    ? list
        .map(
          (s, i) =>
            (i && period(s.date) === period(list[i - 1].date)
              ? ""
              : `<h2>${period(s.date)}</h2>`) +
            `<div class="task">${sessionRow(s, true)}${running.has(s.id) || queue.includes(s) ? action("stop:" + s.id, "Stop " + s.title, "square") : s.error ? action("retry:" + s.id, "Try again: " + s.title, "refresh-cw") : ""}</div>`,
        )
        .join("")
    : blank(
        "search",
        "No matches",
        "Search looks through titles and everything said in a session.",
        btn("clear", "Clear filters"),
      );
}
function historyPage() {
  if (session) return conversation();
  return (
    heading(
      "History",
      data.history.length
        ? data.history.length +
            (data.history.length === 1 ? " session" : " sessions")
        : "Your AI sessions, saved on this computer.",
      data.history.length ? searchBox("Search sessions") : "",
    ) +
    (product.drafts().length
      ? `<section class="today waiting"><h2>Waiting for you to send</h2>${product.drafts().slice(0, 5).map(product.draftRow).join("")}</section>`
      : "") +
    (data.history.length
      ? `<div class="tabs" role="group" aria-label="Filter">${tabs()}</div>`
      : "") +
    `<section id="rows" class="history">${
      data.history.length
        ? sessions()
        : blank(
            "sparkles",
            "No sessions yet",
            "Everything you and the AI write is saved here so you can pick it up again.",
            btn("nav:AI tools", "Choose a tool"),
          )
    }</section>`
  );
}
// Very long or malformed replies can stall the Markdown parser, so show those as text.
// Only web searches may show links, since those are their sources.
function markdown(text, links) {
  try {
    if (text.length > 20000) throw Error();
    return DOMPurify.sanitize(marked.parse(text), {
      ALLOWED_TAGS:
        "p strong em ol ul li h1 h2 h3 h4 hr br blockquote code pre table thead tr th td tbody"
          .split(" ")
          .concat(links ? "a" : []),
      ALLOWED_ATTR: links ? ["href"] : [],
      ALLOWED_URI_REGEXP: /^https?:\/\//i,
    });
  } catch {
    return `<pre>${esc(text)}</pre>`;
  }
}
const followUps = [
  [
    "Which keywords am I missing for this role?",
    "Write a summary for my target role",
  ],
  ["Give me three headline options", "Shorten the About section"],
  ["Give me a hint", "Finish the interview and debrief me"],
  ["Make it shorter", "Write a follow-up for next week"],
  ["Ask me the hardest question", "Which gap should I work on first?"],
  ["Turn this into a study plan", "What would a senior answer add?"],
  ["Which gap matters most?", "How should I explain the gaps?"],
  ["What changed in the last month?", "Who are the main competitors?"],
  ["Find more like these", "Only show remote roles"],
];
function contextView(s) {
  const { target, role, resume, input } = shared(s);
  const items = [
    ["Target role", target],
    ["Application", role && role.title + " at " + role.company],
    ["Job notes", role?.description],
    [agents[s.index][3].replace(" (optional)", ""), input],
    ["Saved resume", resume],
  ].filter(([, text]) => text);
  return `<details class="context"><summary>What was shared</summary><dl>${items.map(([name, text]) => `<dt>${name}</dt><dd>${esc(text)}</dd>`).join("")}</dl></details>`;
}
function conversation() {
  const s = session,
    queued = queue.includes(s),
    busy = queued || running.has(s.id),
    end = s.messages.length - 1;
  return (
    heading(
      s.title,
      sessionAgent(s) + " · " + ago(s.date),
      busy
        ? btn("stop", "Stop", "square")
        : btn("delete:history:" + s.id, "Delete", "trash", "danger"),
      btn("nav:History", "History", "arrow-left", "link"),
    ) +
    contextView(s) +
    (end > 1
      ? `<p class="hint">${icon("sparkles", 13)}Written by AI. Treat it as suggestions and check facts before you use them.</p>`
      : "") +
    s.messages
      .slice(2)
      .map((m, i) =>
        m.role === "user"
          ? `<section class="said"><small>You</small><p>${esc(m.content)}</p></section>`
          : `${answer(s, m, i + 2)}<div class="after">${btn(i + 2 === end ? "copy" : "copy:" + (i + 2), "Copy", "copy", "link")}${s.index === 3 ? btn("log:" + (i + 2), "Save to outreach", "send", "link") : ""}</div>`,
      )
      .join("") +
    (busy
      ? `<div class="pending" role="status"><span class="spin"></span><div><b>${queued ? "Queued" : esc(s.config.provider) + " is working"}</b><p>${queued ? "This starts when the sessions before it finish. Keep RayJobPrep open." : "This can take a few minutes, and stops by itself after 10. You can use the rest of the app meanwhile."}</p></div>${queued ? "" : `<time data-since="${running.get(s.id)}" aria-hidden="true"></time>`}</div>`
      : s.error
        ? failure(s)
        : `<form id="reply" class="stack">${area("Your reply", "answer", drafts()["reply:" + s.id], "Ask a follow-up or answer the question…")}<footer><div class="quick">${followUps[s.index].map((text) => btn("suggest:" + text, text)).join("")}</div><button class="primary" title="${shortcut("Enter")}">Send reply</button></footer></form>`)
  );
}
// Suggestions come first. The full text stays one click away.
function answer(s, m, i) {
  const text = `<article>${markdown(m.content, webTools.includes(s.index))}</article>`;
  if (s.index === 7) {
    const name = shared(s).role?.company ?? "",
      sheet = research.sheet(m, i, name, i === s.messages.length - 1);
    if (sheet)
      return `${sheet}<details class="written"><summary>Answer as written</summary>${text}</details>`;
  }
  const latest = Math.max(...suggestions(s).map((x) => x.message));
  const review =
    product.review(s, i, reviewing, changed, i === latest) ||
    product.roles(s, i);
  return review
    ? `<article>${markdown(product.summary(m))}</article>${review}<details class="written"><summary>${s.index === 8 ? "Full answer" : "Full written review"}</summary>${text}</details>`
    : text;
}
function failure(s) {
  const stopped = s.error === "Stopped",
    interrupted = s.error.startsWith("Interrupted");
  const help = stopped
    ? "You stopped this request."
    : interrupted
      ? "RayJobPrep closed before the answer arrived."
      : /quota|rate|limit|capacity/i.test(s.error)
        ? "This usually means your plan's limit. Try later or switch to another agent."
        : /sign|log ?in|auth|credential|401/i.test(s.error)
          ? "Your agent may be signed out. Choose Change agent for the sign-in command."
          : "";
  return `<section class="failed"><b>${stopped ? "Stopped" : interrupted ? "Interrupted" : esc(s.config.provider || "The agent") + " could not finish"}</b>${stopped || interrupted ? "" : `<pre>${esc(s.error)}</pre>`}<p>${help} Your text is saved, so you can try again.</p><div class="quick">${btn("retry", state.config.provider ? "Try again with " + state.config.provider : "Try again", "refresh-cw")}${btn("config", "Change agent", "cpu")}</div></section>`;
}
function tick() {
  for (const el of document.querySelectorAll("[data-since]")) {
    const n = Math.floor((Date.now() - el.dataset.since) / 1000);
    el.textContent = Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
  }
}
setInterval(tick, 1000);
function enhance() {
  // The address is shown, so a link cannot pretend to go somewhere else.
  for (const a of main.querySelectorAll("article a[href]")) {
    a.title = a.href;
    if (a.textContent.trim() === a.getAttribute("href"))
      a.textContent = new URL(a.href).hostname.replace(/^www\./, "");
  }
  const resume = session.index === 6 ? shared(session).resume : "";
  for (const table of main.querySelectorAll("article table")) {
    const wrap = document.createElement("div");
    wrap.className = "scroll";
    table.replaceWith(wrap);
    wrap.append(table);
    const heads = [...table.querySelectorAll("th")].map((th) =>
      th.textContent.trim().toLowerCase(),
    );
    const names = [...table.querySelectorAll("th")].map((th) => th.textContent);
    const score = heads.indexOf("score"),
      evidence = heads.indexOf("evidence");
    for (const { cells } of table.querySelectorAll("tbody tr")) {
      // Narrow windows stack the cells and show these names beside them.
      [...cells].forEach((cell, i) => (cell.dataset.label = names[i] ?? ""));
      const n = parseFloat(cells[score]?.textContent);
      if (n) {
        cells[score].innerHTML =
          `<em class="${n < 4 ? "late" : n < 7 ? "soon" : "s-offer"}">${esc(cells[score].textContent)}</em>`;
      }
      // Whether a quote is real is the one claim the app can check itself.
      const quote = cells[evidence]?.textContent.trim();
      if (resume && quote && !/^(none|n\/a|-|—)\.?$/i.test(quote)) {
        const real = findQuote(resume, quote);
        cells[evidence].insertAdjacentHTML(
          "beforeend",
          `<small class="${real ? "verified" : "unverified"}">${real ? "Found in your resume" : "Not word for word in your resume"}</small>`,
        );
      }
    }
  }
}
// Save openings the search found, as roles to decide on.
function saveRoles(i, n) {
  const store = data,
    found = openings(session, i).filter((_, at) => n === undefined || at === n);
  const added = [];
  for (const { name, company, location, pay, posted, why, channel } of found) {
    const x = { id: uuid(), name, company, location, pay, channel };
    if (duplicateOf(x, [...store.jobs, ...added])) continue;
    update(x, { date: day(), due: "", next: "", notes: "", status: "Saved" });
    const note = [posted && "Posted " + posted + ".", why]
      .filter(Boolean)
      .join(" ");
    Object.assign(
      x,
      logged(x, { at: day(), note: ("Found by AI. " + note).trim() }),
    );
    added.push(x);
  }
  store.jobs.unshift(...added);
  save();
  render();
  toast(
    added.length === 1
      ? added[0].name + " at " + added[0].company + " saved"
      : added.length + " roles saved",
    [
      [
        "View",
        () => {
          go("Applications");
          set({ filter: "Saved" });
          render();
        },
      ],
      ...undoable(
        () => (store.jobs = store.jobs.filter((x) => !added.includes(x))),
      ),
    ],
  );
}
const agentPage = () => (page === "AI tools" ? agent : null);
// Store the PDF with the resume it belongs to, or forget it with the resume.
function keepFile() {
  if (demo()) return;
  const file = data.resume.trim() ? newFile : { bytes: null };
  set({ newFile: null });
  if (!file) return;
  set({ resumeFile: file.bytes ? file : null });
  data.file = file.bytes ? file.id : "";
  api
    .saveResume(resumeFile)
    .catch(() => problem("The PDF could not be stored. Its text is saved."));
}
// Show a mark and its suggestion together.
function showMark(key) {
  const x = suggestions(session).find((x) => x.key === key);
  if (x && x.state !== reviewing) {
    set({ reviewing: x.state });
    render();
  }
  for (const el of main.querySelectorAll(".on")) el.classList.remove("on");
  for (const el of [
    main.querySelector(`.desk [data-mark="${key}"]`),
    main.querySelector(`.suggestion[data-key="${key}"]`),
  ]) {
    el?.classList.add("on");
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
}
// The saved resume with every change that needs nothing from the user.
function acceptAll() {
  const store = data,
    s = session,
    before = store.resume,
    decided = s.decisions,
    kept = { ...drafts() };
  const base = product.baseText(s, suggestions(s));
  const list = suggestions(s).filter(
    (x) =>
      x.state === "open" &&
      !gaps.test(x.after) &&
      // Later answers can rewrite the same bullet. Use what is on screen.
      x.message === Math.max(...suggestions(s).map((x) => x.message)),
  );
  const { text, used } = suggested(base, list);
  store.resume = text;
  delete drafts()["profile:resume"];
  delete drafts()["tool:0"];
  s.decisions = { ...decided };
  for (const x of used) s.decisions[x.key] = "accepted";
  commit();
  toast(
    used.length === 1 ? "1 change accepted" : used.length + " changes accepted",
    undoable(() => {
      if (store.resume !== text)
        return problem("Your resume changed since, so it was left as it is.");
      store.resume = before;
      for (const name of ["profile:resume", "tool:0"])
        if (kept[name] !== undefined) store.drafts[name] ??= kept[name];
      if (decided) s.decisions = decided;
      else delete s.decisions;
    }),
  );
}
async function openLinkedin() {
  const typed = $("#profile")?.elements.linkedin.value ?? data.linkedin;
  // LinkedIn sends "me" to the profile of whoever is signed in.
  const url = linkedinUrl(typed) || "https://www.linkedin.com/in/me/";
  if (
    (await api.open(url, "chrome")) !== true &&
    (await api.open(url, "default")) !== true
  )
    problem("Couldn’t open your browser. Go to " + url);
}
const gaps = /\[[^\]]*\]/;
const suggestion = (key) => suggestions(session).find((x) => x.key === key);
// Returns a function that puts the earlier decision back.
function decide(key, value) {
  const s = session,
    before = s.decisions;
  s.decisions = { ...before, [key]: value };
  if (!value) delete s.decisions[key];
  return () => {
    if (before) s.decisions = before;
    else delete s.decisions;
  };
}
// Put a suggestion into the saved resume or LinkedIn text.
function accept(x, text) {
  const linkedin = session.index === 1,
    name = linkedin ? "profile" : "resume",
    store = data,
    kept = drafts();
  // Unsaved copies get the same edit, or they would bring the old text back.
  const copies = [
    [store, name],
    [kept, "profile:" + name],
    [kept, "tool:" + session.index],
  ];
  const before = copies.map(([from, key]) => from[key]),
    was = findPassage(store[name], x.before, !linkedin)?.now ?? x.before;
  const swap = (from) => {
    const match = findPassage(from, x.before, !linkedin);
    return match
      ? from.slice(0, match.start) +
          text.trim() +
          from.slice(match.start + match.now.length)
      : from;
  };
  for (const [from, key] of copies)
    if (from[key] !== undefined) from[key] = swap(from[key]);
  const after = copies.map(([from, key]) => from[key]);
  const reopen = decide(x.key, "accepted");
  rewritten.delete(x.after);
  commit();
  toast(
    (linkedin ? "LinkedIn text" : "Resume") + " updated in your profile",
    undoable(() => {
      // Later typing stays, also in a copy started since. Only the passage
      // goes back.
      copies.forEach(([from, key], i) => {
        if (from[key] === undefined) return;
        from[key] =
          from[key] === after[i]
            ? before[i]
            : from[key].replace(text.trim(), () => was);
      });
      reopen();
    }),
  );
}
// Text typed into a suggestion that was not accepted yet.
const rewritten = new Map();
function adjust(x) {
  modal(
    "Edit before accepting",
    `<div class="was"><small>In your profile now</small><p>${esc(x.before)}</p></div>` +
      area("New text", "bullet", rewritten.get(x.after) ?? x.after) +
      '<p id="wrong" class="error" role="alert"></p>' +
      `<p>${gaps.test(x.after) ? "Replace each [bracketed] question with a fact you can defend, or remove it." : "Check that every word is true before you use it."} This changes the text saved in your profile, which every tool uses. Your original file stays the same.</p>`,
    ({ bullet }) => {
      if (gaps.test(bullet) || !bullet.trim()) {
        $("#wrong").textContent = bullet.trim()
          ? "Replace the [bracketed] questions with real facts first."
          : "Write the new text first.";
        field.setAttribute("aria-invalid", "true");
        return field.focus();
      }
      accept(x, bullet);
    },
    "Accept",
  );
  const field = dialog.querySelector("textarea");
  field.setAttribute("aria-describedby", "wrong");
  field.oninput = (e) => {
    field.removeAttribute("aria-invalid");
    rewritten.set(x.after, e.target.value);
    $("#wrong").textContent = "";
  };
}
function continueSession(answer) {
  const s = session;
  const retry = answer === undefined;
  const target =
    retry || s.restored || !s.config.provider ? { ...state.config } : s.config;
  if (!target.provider) return configure();
  const send = () => {
    if (session !== s || running.has(s.id)) return;
    s.config = target;
    delete s.restored;
    if (!retry) {
      s.messages.push({ role: "user", content: answer });
      delete drafts()["reply:" + s.id];
    }
    generate(s);
  };
  if (!s.restored && s.config.provider === target.provider) return send();
  modal(
    "Share conversation with " + target.provider + "?",
    "<p>" +
      (s.restored ? "This conversation came from a backup. " : "") +
      "Sending will share the full conversation, including any resume and job notes in the session context, with " +
      esc(agentName(target)) +
      ". Future replies will use this agent.</p>",
    () => {
      dialog.close();
      send();
    },
    "Share and send",
  );
}
// Start reading at the top of the newest answer.
function showAnswer() {
  const answers = main.querySelectorAll("article");
  if (answers.length > 1) [...answers].at(-1).scrollIntoView();
  else main.scrollTop = 0;
}
async function generate(s, quiet) {
  if (running.has(s.id)) return;
  running.set(s.id, Date.now());
  s.error = "Interrupted. Retry to continue.";
  save();
  // Queued sessions must not disturb the page someone is working on.
  if (!quiet || session === s) {
    render();
    main.scrollTop = main.scrollHeight;
  } else refreshActivity();
  const answer = await api
    .model(s.config, s.id, s.messages, webTools.includes(s.index))
    .catch((e) => ({ error: e.message }));
  running.delete(s.id);
  s.error = answer.error || "";
  if (!s.error) s.messages.push({ role: "assistant", content: answer });
  save();
  const news = s.title + (s.error ? " needs attention" : " is ready");
  if (!quiet)
    alertAway(
      agents[s.index][0] + (s.error ? " needs attention" : " is ready"),
    );
  if (session === s) {
    render();
    showAnswer();
    return say(news);
  }
  unseen.add(s.id);
  refreshActivity();
  if (quiet || !data.history.includes(s)) return;
  notify(news, [["Open", () => openSession(s)]]);
}
function refreshActivity() {
  sidebar();
  if (page === "History" && !session) redraw();
  if (page === "AI tools" && agent === null) render();
}
let draining = false,
  finished = [];
async function drain() {
  if (draining) return;
  draining = true;
  while (queue.length) {
    const s = queue.shift();
    await generate(s, true);
    finished.push(s);
    // A limit or sign-in problem would fail every session after this one too.
    if (s.error && s.error !== "Stopped") {
      for (const next of queue)
        next.error = "Not started, because the session before it failed.";
      set({ queue: [] });
      save();
    }
  }
  draining = false;
  const ready = finished.filter((s) => !s.error).length,
    failed = finished.some((s) => s.error && s.error !== "Stopped");
  finished = [];
  refreshActivity();
  const news =
    ready +
    (ready === 1 ? " role match is ready" : " role matches are ready") +
    (failed ? ". The rest need attention" : "");
  if (!ready && !failed) return;
  notify(news, [
    [
      "Open",
      () => {
        if (dialog.open) dialog.close();
        go("History");
      },
    ],
  ]);
  alertAway(news);
}
// Compare several roles with the resume, one after another.
function compareMany(list) {
  if (!state.config.provider) return configure();
  if (!data.resume.trim()) return problem("Save your resume in Profile first.");
  const ready = list.filter((x) => x.notes?.trim()),
    batch = ready.slice(0, 25),
    skipped = list.length - ready.length;
  if (!batch.length)
    return problem("Add the job description to these roles first.");
  const store = data;
  modal(
    `Compare ${batch.length === 1 ? "1 role" : batch.length + " roles"} with your resume?`,
    `<p>Your target role, resume and each role's details and notes are sent to ${esc(agentName(state.config))}, one role at a time. This makes ${batch.length === 1 ? "1 request" : batch.length + " requests"} on your own plan.</p>` +
      (skipped
        ? `<p>${skipped === 1 ? "1 role has" : skipped + " roles have"} no job description and will be skipped.</p>`
        : "") +
      (ready.length > batch.length
        ? "<p>Only the first 25 are included. Run the others afterwards.</p>"
        : "") +
      "<p>You can keep working. Keep RayJobPrep open until they finish.</p>",
    () => {
      const added = batch.map((job) => ({
        index: 6,
        id: uuid(),
        title: agents[6][0] + " · " + job.company,
        config: { ...state.config },
        date: day(),
        error: "Interrupted. Retry to continue.",
        messages: prompt(6, "", job, store),
        job: job.id,
      }));
      store.history.unshift(...added);
      queue.push(...added);
      picked.clear();
      commit();
      toast(
        added.length === 1
          ? "Comparing 1 role"
          : "Comparing " + added.length + " roles",
      );
      drain();
    },
    "Compare",
  );
}
// Desktop notifications never name people or companies, since others may see
// the screen.
const alertAway = (text) =>
  state.prefs.reminders !== false && !document.hasFocus() && api.notify(text);
let today = day();
async function everyMinute() {
  // Left open overnight, "Today" has to move on. Wait for a quiet moment.
  if (
    today !== day() &&
    !dialog.open &&
    !document.activeElement.matches("input, textarea, select")
  ) {
    today = day();
    render();
  }
  if (new Date().getHours() < 9 || state.prefs.reminded === day()) return;
  const due = [...state.real.jobs, ...state.real.people].filter(
    (x) => x.due && x.due <= day() && !closed.includes(x.status),
  ).length;
  if (
    due &&
    (await alertAway(
      due + (due === 1 ? " next step is due" : " next steps are due"),
    ))
  ) {
    state.prefs.reminded = day();
    save();
  }
}
setInterval(everyMinute, 60000);
function openSession(s) {
  if (dialog.open) dialog.close();
  unseen.delete(s.id);
  set({ session: s, reviewing: "open", page: "History" });
  render();
  showAnswer();
  land();
}
function backup() {
  const row = (title, text, control) =>
    `<section class="setting"><div><h3>${title}</h3><p>${text}</p></div>${control}</section>`;
  modal(
    "Local data",
    "<p>Your workspace is encrypted and stays on this computer.</p>" +
      row(
        "Back up",
        "Includes drafts and history, not sample data. Opens only with this account on this computer.",
        btn("export", "Export encrypted backup", "download"),
      ) +
      row(
        "Move to another computer",
        "A readable file. Anyone who has it can see your personal information.",
        btn("export:portable", "Export unencrypted JSON", "download"),
      ) +
      row(
        "Restore a trusted backup",
        "Replaces your records after you confirm.",
        `<label class="file">${icon("upload")}Choose backup<input id="restore" type="file" accept=".json,.rjp"></label>`,
      ) +
      (canUndoRestore
        ? row(
            "Undo last restore",
            "Goes back to the copy saved just before it.",
            btn("undoRestore", "Undo restore", "rotate-ccw"),
          )
        : "") +
      row(
        "Desktop notifications",
        "While RayJobPrep is open behind other windows: due next steps once a day, and finished AI sessions. Names are never shown.",
        `<label class="check"><input type="checkbox" id="reminders" ${state.prefs.reminders === false ? "" : "checked"}>On</label>`,
      ) +
      (demo()
        ? ""
        : row(
            "Sample data",
            "Try things out without touching your own records.",
            btn("demo", "Open sample data", "panels-top-left"),
          )),
  );
}

function confirmRestore(v) {
  validateBackup(v);
  if (running.size || queue.length)
    return problem("Finish running sessions first.");
  modal(
    "Replace personal workspace?",
    "<p>This replaces your records, profile, drafts and history. RayJobPrep will save one encrypted undo copy on this computer. Your current agent stays selected. You will be asked before sharing any restored chat.</p>",
    async () => {
      const form = dialog.querySelector("form");
      form.inert = true;
      const preventClose = (e) => e.preventDefault();
      dialog.addEventListener("cancel", preventClose);
      try {
        for (const s of v.real.history) s.restored = true;
        await replaceWorkspace(v.real);
        dialog.close();
        forget();
        go("Overview");
        toast("Workspace restored. Undo is available in Local data.");
      } catch {
        save();
        problem("Restore failed. Check available storage.");
      } finally {
        form.inert = false;
        dialog.removeEventListener("cancel", preventClose);
      }
    },
    "Replace data",
  );
}
function validate(v) {
  const d = v.real;
  if (!v.config || !d || ![d.jobs, d.people, d.history].every(Array.isArray))
    throw Error();
  for (const x of [...d.jobs, ...d.people, ...d.history])
    if (!/^[a-f0-9-]{36}$/.test(x.id) || typeof x.date !== "string")
      throw Error();
  for (const x of [...d.jobs, ...d.people])
    if (![x.company, x.name, x.due].every((t) => typeof t === "string"))
      throw Error();
  for (const s of d.history) {
    if (
      !Number.isInteger(s.index) ||
      !agents[s.index] ||
      !s.config ||
      !Array.isArray(s.messages) ||
      !s.messages.every((m) => typeof m?.content === "string")
    )
      throw Error();
    JSON.parse(s.messages[1].content);
  }
}
const applying = createApply({
  dialog,
  esc,
  btn,
  modal,
  toast,
  save,
  render,
  getData: () => data,
  getConfig: () => state.config,
  update,
});
const hub = createHub({
  esc,
  icon,
  btn,
  action,
  ago,
  heading,
  blank,
  modal,
  toast,
  notify,
  problem,
  save,
  render,
  commit,
  undoable,
  applying,
  demo,
  prefs,
  close: () => dialog.close(),
  dismiss: (x) => dismissRole(x),
  link: (v) => link("jobs", v),
  page: () => page,
  data: () => data,
  config: () => state.config,
});
let importRevision = 0;
document.addEventListener("change", async (e) => {
  const el = e.target;
  if (el.dataset.job) hub.pick(el.dataset.job, el.checked);
  if (el.dataset.status) {
    const [k, id] = el.dataset.status.split(":");
    setStatus([data[k].find((x) => x.id === id)], el.value);
  }
  if (el.dataset.next) {
    const [k, id] = el.dataset.at.split(":"),
      x = data[k].find((x) => x.id === id),
      name = el.dataset.next,
      before = x[name];
    x[name] = el.value;
    save();
    // Focus is moving through the pane, so only redraw the list.
    $(".tabs").innerHTML = tabs();
    $("#rows").innerHTML = rows();
    delete drafts()[`record:${k}:${id}:${name}`];
    toast(
      "Next step saved",
      undoable(() => (x[name] = before)),
    );
  }
  if (el.dataset.bulk && el.value) {
    const list = data[key()].filter((x) => picked.has(x.id));
    picked.clear();
    if (el.dataset.bulk === "status") setStatus(list, el.value);
    else
      change(
        list,
        () => ({ due: soon[el.value]() }),
        "Next step for " + many(list) + ": " + el.value.toLowerCase(),
      );
    land();
  }
  if (el.name === "role" && el.form.id === "run") {
    if (agent === 7) {
      delete drafts()["tool:7"];
      el.form.elements.input.value = toolText(el.value);
    }
    $(".sent").outerHTML = sent(el.value);
  }
  if (el.id === "reminders") {
    state.prefs.reminders = el.checked;
    save();
  }
  if (el.id === "period") {
    set({ range: parseInt(el.value.split(" ")[1]) });
    prefs().range = range;
    save();
    render();
  }
  if (el.dataset.into) {
    const revision = ++importRevision;
    if (!el.files.length) return;
    const target = el.form.elements[el.dataset.into],
      name = draftName(target);
    const current = () => revision === importRevision && target.isConnected;
    const drop = el.closest("label");
    drop.classList.add("reading");
    try {
      if (!/\.(pdf|docx|txt|md)$/i.test(el.files[0].name))
        return problem("Choose a PDF, DOCX, TXT or MD file.");
      const { text, linkedin } = await readFile(el.files[0]);
      if (!current()) return;
      if (text.length > 500000)
        return problem("Choose a document with at most 500,000 characters.");
      if (!text.trim()) throw Error();
      const before = target.value,
        earlier = newFile;
      const pdf = /\.pdf$/i.test(el.files[0].name);
      const original = el.dataset.into !== "profile" && agentPage() !== 1;
      const chosen = original &&
        !demo() && {
          id: uuid(),
          name: el.files[0].name,
          bytes: pdf && new Uint8Array(await el.files[0].arrayBuffer()),
        };
      if (!current()) return;
      const fill = (value, file) => {
        if (chosen) set({ newFile: file });
        keepDraft(name, value);
        // Undo can come after leaving the page and returning.
        const field = [...main.querySelectorAll("textarea")].find(
          (el) => draftName(el) === name,
        );
        if (field) {
          field.value = value;
          editing.delete(field.name);
          render();
        }
      };
      const own = !linkedin || (drafts()["profile:linkedin"] ?? data.linkedin);
      if (!own && page === "Profile") keepDraft("profile:linkedin", linkedin);
      else if (!own) data.linkedin = linkedin;
      // A new document without a PDF must not keep showing the old one.
      fill(text, pdf ? chosen : chosen && { ...chosen, bytes: null });
      toast(
        "Imported " +
          words(text) +
          " words" +
          (own ? "" : " and your LinkedIn link") +
          ". Check that nothing is missing.",
        before.trim() ? [["Undo", () => fill(before, earlier)]] : [],
      );
    } catch (err) {
      if (!current()) return;
      console.error(err);
      problem(
        "Import failed. Use a file under 12 MB and at most 100 PDF pages, or paste the text.",
      );
    } finally {
      drop.classList.remove("reading");
      // Lets the same file be chosen again, unless a newer one is being read.
      if (revision === importRevision) el.value = "";
    }
  }
  if (el.id === "restore" && el.files.length) {
    try {
      const file = el.files[0];
      if (file.size > 64 * 1024 * 1024)
        return problem("Backup exceeds 64 MiB.");
      const v = await api.restore(new Uint8Array(await file.arrayBuffer()));
      if (el.isConnected && dialog.open) confirmRestore(v);
    } catch {
      problem(
        "Invalid RayJobPrep backup. Encrypted files only open with the original account and computer.",
      );
    }
  }
});
// Files can be dropped anywhere on a page that imports one.
const hasFile = (e) => e.dataTransfer.types.includes("Files");
document.addEventListener("dragover", (e) => {
  if (hasFile(e)) e.preventDefault();
});
document.addEventListener("drop", (e) => {
  if (!hasFile(e)) return;
  e.preventDefault();
  const input =
    e.target.closest?.(".source")?.querySelector("[data-into]") ??
    $("[data-into]");
  if (!input || dialog.open || !e.dataTransfer.files.length) return;
  input.files = e.dataTransfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
document.addEventListener("input", (e) => {
  if (e.target.matches("#profile textarea, #run textarea")) importRevision++;
  // Keep the editor open while someone is typing in it.
  if (e.target.matches(".doc textarea")) editing.add(e.target.name);
  if (e.target.id === "find") results(e.target.value);
  if (e.target.form?.id === "log") typed.set(shown, e.target.value);
  if (e.target.dataset.message) {
    shownRecord().draft = e.target.value;
    saveSoon();
  }
  if (e.target.id === "search") {
    set({ query: e.target.value });
    reset();
    $("#rows").innerHTML = page === "History" ? sessions() : rows();
    const n = $("#rows").querySelectorAll(".record, .item").length;
    say(n ? n + (n === 1 ? " match" : " matches") : "No matches");
  }
  if (e.target.form?.id === "profile") setTimeout(profileState);
  if (!["file", "checkbox"].includes(e.target.type) && draftName(e.target))
    keepDraft(draftName(e.target), e.target.value);
});
// Moving through the list with the pane open shows each record in turn.
document.addEventListener("focusin", (e) => {
  const row = e.target.closest('#rows [data-do^="show:"]');
  const id = row?.dataset.do.split(":")[2];
  if (!shown || !id || id === shown) return;
  set({ shown: id });
  drawPane();
  $("#pane").scrollTop = 0;
});
// Cards can be dragged to another column. Their status menu does the same.
let dragged;
document.addEventListener("dragstart", (e) => {
  dragged = e.target.closest?.("[data-drag]")?.dataset.drag;
});
document.addEventListener("dragend", () => {
  dragged = null;
  $(".column.over")?.classList.remove("over");
});
document.addEventListener("dragover", (e) => {
  const column = dragged && e.target.closest("[data-drop]");
  $(".column.over")?.classList.remove("over");
  if (!column) return;
  e.preventDefault();
  column.classList.add("over");
});
document.addEventListener("drop", (e) => {
  const column = dragged && e.target.closest("[data-drop]");
  if (!column) return;
  e.preventDefault();
  const [k, id] = dragged.split(":"),
    x = data[k].find((x) => x.id === id);
  dragged = null;
  if (x.status !== column.dataset.drop) setStatus([x], column.dataset.drop);
  else column.classList.remove("over");
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (!dialog.open) palette();
    else if (dialog.className === "palette") dialog.close();
  }
  if (e.target.id === "search" && e.key === "Escape" && query) {
    e.target.value = "";
    e.target.dispatchEvent(new Event("input", { bubbles: true }));
  }
  const keys =
    !dialog.open &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !e.target.matches("input:not(.pick), textarea, select");
  const step = { ArrowDown: 1, ArrowUp: -1, ...(keys && { j: 1, k: -1 }) }[
    e.key
  ];
  if (e.key === "Escape" && !dialog.open && shown && e.target.id !== "search")
    closePane();
  // E edits and X dismisses the row with focus, or the open record.
  if (keys && e.target.closest("#browse") && ["e", "x"].includes(e.key)) {
    const row = e.target.closest('#rows [data-do^="show:"]');
    const id = row ? row.dataset.do.split(":")[2] : shown;
    const x = data[key()].find((x) => x.id === id);
    if (x && e.key === "e") {
      e.preventDefault();
      edit(key(), id);
    }
    if (x?.status === "Saved" && e.key === "x") dismissRole(x);
  }
  if (e.key === "Enter" && e.target.matches("span[role=button]"))
    e.target.click();
  if (/^[jk]$/.test(e.key) && keys && [main, document.body].includes(e.target))
    return $("#rows")?.querySelector(".record, .remind, .item")?.focus();
  // Most keys would otherwise pick and save a value without opening the menu.
  if (
    e.target.matches(".status, [data-bulk], #period") &&
    !e.ctrlKey &&
    !e.metaKey &&
    !/^(Tab|Shift|Escape|Enter| |F\d+)$/.test(e.key)
  ) {
    e.preventDefault();
    if (step) e.target.showPicker();
  }
  const row = e.target.closest("main .line, main .item, #search");
  if (step && row && !e.target.matches("select")) {
    // The pane has rows of its own, which are not part of the list.
    const area = e.target.closest("#pane") || $("#browse #rows") || main;
    const list = [...area.querySelectorAll(".record, .remind, .item")];
    const at = list.findIndex((el) => el === row || row.contains(el));
    const next = list[at + step];
    if (next) next.focus();
    else if (at === 0) $("#search")?.focus();
    e.preventDefault();
  }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !dialog.open) {
    if (e.key.toLowerCase() === "f" && $("#search")) {
      e.preventDefault();
      $("#search").select();
    }
    if (e.key.toLowerCase() === "n") {
      e.preventDefault();
      edit(page === "Outreach" ? "people" : "jobs");
    }
  }
  if (e.target.id === "find") {
    if (step) moveResult(step);
    if (e.key === "Enter") $("#results [aria-selected=true]")?.click();
    if (step || e.key === "Enter") e.preventDefault();
  }
  if (
    e.key === "Enter" &&
    (e.ctrlKey || e.metaKey) &&
    e.target.matches("textarea")
  )
    e.target.form.requestSubmit();
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  if (e.target.id === "log" && v.note.trim()) {
    const [k, id] = e.target.dataset.at.split(":");
    typed.delete(id);
    change(
      [data[k].find((x) => x.id === id)],
      (x) => logged(x, { at: day(), note: v.note.trim() }),
      "Added to the " + (k === "jobs" ? "timeline" : "contact history"),
    );
    $("#log input").focus();
  }
  if (e.target.id === "profile") {
    hide();
    // The checkers start from the profile, so drop a draft the new text replaces.
    if (v.resume !== data.resume) delete drafts()["tool:0"];
    if (v.profile !== data.profile) delete drafts()["tool:1"];
    v.linkedin =
      linkedinUrl(v.linkedin) ||
      v.linkedin.trim() ||
      linkedinUrl(v.resume) ||
      linkedinUrl(v.profile);
    Object.assign(data, v);
    keepFile();
    dropDrafts("profile:");
    editing.clear();
    render();
    save().then((ok) => {
      if (!ok) return;
      toast("Profile saved");
      nextStep();
    });
  }
  if (e.target.id === "run") {
    if (!state.config.provider) return configure();
    if (!v.input.trim() && ![2, 4, 6, 7, 8].includes(agent))
      return problem("Add text before starting.");
    const job = data.jobs.find((j) => j.id === v.role);
    if (agent === 6 && !(job?.notes.trim() && data.resume.trim()))
      return problem(
        !job
          ? "Choose the role to compare with."
          : !job.notes.trim()
            ? "Add the job description to this role first."
            : "Save your resume in Profile first.",
      );
    if (agent === 7 && !job)
      return problem("Choose the role whose company you want to research.");
    if (v.target?.trim()) {
      data.target = v.target.trim();
      delete drafts()["profile:target"];
    }
    // Messages started from a contact begin with "Name at Company".
    const person =
      agent === 3 &&
      data.people.find((x) =>
        v.input.startsWith(x.name + " at " + x.company + "\n"),
      );
    if (v.keep) {
      const name = profileFields[agent + 1];
      data[name] = v.input;
      if (name === "resume") keepFile();
      delete drafts()["profile:" + name];
    }
    set({
      session: {
        index: agent,
        id: uuid(),
        title: agents[agent][0] + (job ? " · " + job.company : ""),
        config: { ...state.config },
        date: day(),
        messages: prompt(agent, v.input, job, data),
        ...(job ? { job: job.id } : {}),
        ...(person ? { person: person.id } : {}),
      },
    });
    data.history.unshift(session);
    set({ page: "History", reviewing: "open" });
    delete drafts()["tool:" + agent];
    delete drafts()["role:" + agent];
    generate(session);
  }
  if (e.target.id === "reply" && v.answer.trim()) {
    continueSession(v.answer);
  }
});
document.addEventListener("click", async (e) => {
  const source = e.target.closest("article a[href]");
  if (source) {
    e.preventDefault();
    if ((await api.open(source.href, "default")) !== true)
      problem("Couldn’t open your browser. Copy the link into your browser.");
    return;
  }
  if (e.target.dataset.pick) return pick(e.target.dataset.pick, e.shiftKey);
  const button = e.target.closest("[data-do]");
  if (!button) return;
  // The list moves up after the first click, so a double click would hit the next row.
  if (e.detail > 1 && button.closest(".task")) return;
  const [op, k, id] = button.dataset.do.split(":");
  if (button.role === "option") dialog.close();
  if (op.startsWith("hub-")) return hub.act(op, k);
  switch (op) {
    case "nav":
      set({ agent: null });
      go(k);
      break;
    case "palette":
      palette();
      break;
    case "show":
      show(k, id);
      break;
    case "other":
      dialog.close();
      show("jobs", k);
      break;
    case "close-pane":
      closePane();
      break;
    case "view":
      picked.clear();
      keepPref("view", k);
      render();
      $(`[data-do="view:${k}"]`).focus();
      break;
    case "dismiss-role":
      if (dialog.open) dialog.close();
      dismissRole(data.jobs.find((x) => x.id === k));
      break;
    case "submitted":
      askSubmitted(data.jobs.find((x) => x.id === k));
      break;
    case "mark-sent":
      if (unsent(shownRecord())) askSent(shownRecord());
      else {
        problem("Write the message first.");
        $("[data-message]").focus();
      }
      break;
    case "copy-message":
      await navigator.clipboard.writeText($("[data-message]").value);
      toast("Message copied");
      break;
    case "write":
      write(data.people.find((x) => x.id === k));
      break;
    case "reach": {
      const { role } = shared(session),
        job = data.jobs.find((x) => x.id === session.job);
      // Someone linked to this role first, then anyone at the company.
      const there = data.people.filter(
        (x) =>
          !closed.includes(x.status) &&
          sameName(x.company) === sameName(role.company),
      );
      const person = there.find((x) => job && x.job === job.id) ?? there[0];
      if (person) write(person);
      else {
        edit("people", undefined, {
          company: role.company,
          job: job?.id ?? "",
          status: "Draft",
        });
        toast(
          "Add who you are writing to. Then choose Draft with AI and it will use this research.",
          [],
          9000,
        );
      }
      break;
    }
    case "compare":
      start(6, k);
      break;
    case "contact": {
      const { company } = data.jobs.find((x) => x.id === k);
      edit("people", undefined, { company, job: k, status: "Draft" });
      break;
    }
    case "review":
      set({ reviewing: k });
      render();
      $(`[data-do="review:${k}"]`).focus();
      break;
    case "accept": {
      const x = suggestion(k);
      if (gaps.test(x.after)) adjust(x);
      else accept(x, x.after);
      break;
    }
    case "acceptAll":
      acceptAll();
      break;
    case "copySuggested": {
      const all = suggestions(session),
        i = Math.max(...all.map((x) => x.message));
      const open = all.filter((x) => x.message === i && x.state === "open");
      await navigator.clipboard.writeText(
        suggested(product.baseText(session, all), open).text,
      );
      toast(
        open.some((x) => gaps.test(x.after))
          ? "Resume copied. Fill in the [brackets] before you use it."
          : "Resume copied",
      );
      break;
    }
    case "save-role":
      saveRoles(Number(k), Number(id));
      break;
    case "save-roles":
      saveRoles(Number(k));
      break;
    case "role-link":
      if (
        (await api.open(openings(session, k)[id].channel, "default")) !== true
      )
        problem("Couldn’t open your browser.");
      break;
    case "linkedin":
      openLinkedin();
      break;
    case "editText":
      editing[editing.has(k) ? "delete" : "add"](k);
      render();
      if (editing.has(k)) $("#text-" + k).focus();
      break;
    case "adjust":
      adjust(suggestion(k));
      break;
    case "copy-suggestion":
      await navigator.clipboard.writeText(suggestion(k).after);
      toast("Suggestion copied");
      break;
    case "reject":
    case "reopen": {
      const back = decide(k, op === "reject" ? "dismissed" : undefined);
      save();
      render();
      toast(
        op === "reject" ? "Suggestion dismissed" : "Back to review",
        undoable(back),
      );
      break;
    }
    case "idle":
      go("Applications");
      set({ filter: "No next step" });
      render();
      break;
    case "stat":
      go(k === "4" ? "Outreach" : "Applications");
      set({
        filter: [
          "Submitted",
          "Reached screening",
          "Reached interview",
          "Reached offer",
          "Contacted",
          "Saved",
        ][k],
      });
      render();
      break;
    case "filter":
      set({ filter: k });
      if (lists.includes(page)) {
        keepPref("filter", k);
        set({ sort: listSort() });
      }
      reset();
      redraw();
      break;
    case "soon": {
      const el = $("dialog [name=due]");
      el.value = soon[k]();
      keepDraft(draftName(el), el.value);
      break;
    }
    case "sort":
      set({ sort: { by: k, down: sort.by === k ? !sort.down : k === "date" } });
      keepPref("sort", sort);
      redraw();
      break;
    case "more":
      set({ limit: limit + 500 });
      redraw();
      break;
    case "unpick":
      picked.clear();
      redraw();
      land();
      break;
    case "compareAll":
      compareMany(found().filter((x) => picked.has(x.id)));
      break;
    case "removeAll":
      confirmRemove(key(), [...picked]);
      break;
    case "clear":
      set({ query: "", filter: "" });
      if (lists.includes(page)) keepPref("filter", "");
      render();
      $("#search").focus();
      break;
    case "edit":
      edit(k, id);
      break;
    case "done": {
      const x = data[k].find((x) => x.id === id);
      change(
        [x],
        () => ({
          due: "",
          next: "",
          ...logged(x, { at: day(), done: x.next || "Follow up" }),
        }),
        "Done: " + (x.next || x.company),
        [followUp([x])],
      );
      break;
    }
    case "snooze":
      change(
        [data[k].find((x) => x.id === id)],
        () => ({ due: day(1) }),
        "Moved to tomorrow",
      );
      break;
    case "prepare":
      start(7, id);
      break;
    case "hide":
      hide();
      land();
      break;
    case "undo": {
      const run = buttons[k || 0];
      hide();
      run();
      land();
      break;
    }
    case "demo":
      if (dialog.open) dialog.close();
      forget();
      set({ data: demo() ? state.real : (state.sample ??= example()) });
      go("Overview");
      save();
      break;
    case "due":
      allDue();
      break;
    case "delete":
      confirmRemove(k, [id]);
      break;
    case "dismiss":
      set({ notice: "" });
      render();
      break;
    case "apply": {
      let job = id && data.jobs.find((x) => x.id === id);
      if (!job) {
        const form = $("dialog form");
        if (!form.reportValidity()) return;
        if (!link(k, form.elements.channel.value))
          return problem("Enter a full link that starts with https://");
        hide();
        job = keep(k, form.dataset.draft.split(":")[2]);
        save();
        render();
        // The record exists now, so a later save must not add it again.
        edit("jobs", job.id);
      }
      applying.begin({ ...job, url: link(k, job.channel) });
      break;
    }
    case "applySetup":
      applying.setup();
      break;
    case "applyFill":
      applying.fillOnly();
      break;
    case "applyDone":
      applying.done();
      break;
    case "applySkip":
      applying.skip();
      break;
    case "mark":
      showMark(k);
      break;
    case "markup":
      set({ changed: k === "changes" });
      render();
      $(`[data-do="markup:${k}"]`).focus();
      break;
    case "answers":
      applying.manage();
      break;
    case "simplify":
    case "open": {
      const chrome = op === "simplify";
      const value = id
        ? data[k].find((x) => x.id === id).channel
        : $("dialog [name=channel]").value;
      let role = id && data[k].find((x) => x.id === id);
      // Save first, so the role is not lost while its form is open in Chrome.
      if (chrome && !id && link(k, value)) {
        const form = $("dialog form");
        if (!form.reportValidity()) break;
        role = keep(k, form.dataset.draft.split(":")[2]);
        save();
        render();
        edit(k, role.id);
      }
      const result = await api.open(
        link(k, value) || value,
        chrome ? "chrome" : "default",
      );
      if (!result) problem("Enter a full link that starts with https://");
      else if (result !== true)
        problem(
          chrome
            ? "Couldn’t open Google Chrome. Copy the job link into the Chrome profile with Simplify Copilot."
            : "Couldn’t open your browser. Copy the link into your browser.",
        );
      else if (chrome) {
        role.opened = day();
        save();
        if (dialog.open) dialog.close();
        render();
        askSubmitted(role);
      }
      break;
    }
    case "revert": {
      const store = data,
        kept = { ...drafts() };
      dropDrafts("profile:");
      save();
      render();
      toast("Profile changes discarded", [
        [
          "Undo",
          () => {
            store.drafts = { ...kept, ...store.drafts };
            save();
            render();
          },
        ],
      ]);
      break;
    }
    case "discard":
      dropDrafts(`record:${k}:${id || "new"}:`);
      save();
      edit(k, id);
      break;
    case "close":
      dialog.close();
      break;
    case "agent":
      set({ agent: Number(k) });
      go("AI tools");
      break;
    case "prep": {
      const form = $("dialog form");
      if (!form.reportValidity()) return;
      const x = keep(k, id);
      commit();
      if (k === "jobs") start(7, id);
      else write(x);
      break;
    }
    case "config":
      configure();
      break;
    case "testAgent":
      testAgent(button);
      break;
    case "session":
      openSession(data.history.find((s) => s.id === k));
      break;
    case "retry":
      if (k) openSession(data.history.find((s) => s.id === k));
      continueSession();
      break;
    case "stop": {
      const s = k ? data.history.find((s) => s.id === k) : session;
      if (queue.includes(s)) {
        set({ queue: queue.filter((x) => x !== s) });
        s.error = "Stopped";
        save();
        render();
      } else api.cancel(s.id);
      break;
    }
    case "copyResume":
      await navigator.clipboard.writeText($("#profile").elements.resume.value);
      toast("Copied resume");
      break;
    case "suggest": {
      const el = $("#reply textarea");
      el.value = [el.value.trim(), k].filter(Boolean).join("\n");
      keepDraft(draftName(el), el.value);
      el.focus();
      break;
    }
    case "log": {
      const draft = session.messages[k].content;
      const person = data.people.find((x) => isAbout(session, "people", x));
      const unfinished = Object.keys(drafts()).some((name) =>
        name.startsWith("record:people:new:"),
      );
      if (person) {
        show("people", person.id);
        change([person], () => ({ draft }), "Saved as a draft. Edit it here.");
      } else if (unfinished) {
        edit("people");
        problem("Save or discard this contact first. Then save the message.");
      } else edit("people", undefined, { draft, status: "Draft" });
      break;
    }
    case "command":
      await navigator.clipboard.writeText(
        button.previousElementSibling.textContent,
      );
      toast("Command copied");
      break;
    case "copy":
      await navigator.clipboard.writeText(session.messages.at(k ?? -1).content);
      toast("Copied response");
      break;
    case "backup":
      backup();
      break;
    case "undoRestore":
      try {
        const original = await api.beforeRestore();
        if (dialog.open && button.isConnected) confirmRestore(original);
      } catch {
        problem("Unable to open the previous workspace.");
      }
      break;
    case "export":
      try {
        if (
          await api.export(
            { real: state.real, config: state.config },
            k === "portable",
          )
        )
          toast("Backup exported");
      } catch {
        problem(
          "Export failed. Choose a different location and keep the backup under 64 MiB.",
        );
      }
      break;
  }
});
render();
