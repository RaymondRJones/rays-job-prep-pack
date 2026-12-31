import icons from "./vendor/icons.js";
import { marked } from "./vendor/marked.esm.js";
import {
  agents,
  stages,
  contacts,
  day,
  empty,
  example,
  prompt,
} from "./data.js";
const $ = (s) => document.querySelector(s);
const main = $("main"),
  dialog = $("dialog");
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;")
    .replaceAll(">", "&gt;");
const icon = (name, size = 18) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
const btn = (action, label, i = "", style = "") =>
  `<button type="button" class="${style}" data-do="${esc(action)}">${i ? icon(i) : ""}${esc(label)}</button>`;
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
const uuid = () => crypto.randomUUID();
let timer;
function toast(msg) {
  clearTimeout(timer);
  $("output").textContent = msg;
  timer = setTimeout(() => ($("output").textContent = ""), 4200);
}
const providers = ["Claude Code", "Codex", "Gemini"];
const agentConfig = (c) =>
  providers.includes(c?.provider)
    ? { provider: c.provider, model: c.model || "" }
    : { provider: "", model: "" };
const agentName = (c) =>
  c.provider ? c.provider + (c.model ? " · " + c.model : "") : "Connect agent";
const valid = (v) => {
  try {
    validate(v);
    return v;
  } catch {
    return null;
  }
};
const loaded = await api.load();
let notice = "";
let state = valid(loaded.current);
if (!state && loaded.exists) {
  const name = await api.quarantine();
  state = valid(loaded.previous);
  notice =
    "Your data file was damaged, so it was set aside as " +
    name +
    ". " +
    (state
      ? "Ray Prep opened the copy saved before your last session."
      : "No earlier copy was found. Restore a backup from Local data.");
}
state ||= { real: empty() };
state.config = agentConfig(state.config);
let data = state.real,
  page = "Overview",
  agent = 0,
  role = "",
  session,
  filter = "",
  query = "",
  range = 7;
const demo = () => data !== state.real;
const save = () =>
  api
    .save(state)
    .catch(() => toast("Save failed. Export a backup before closing."));
// Unsaved text is kept with the workspace until its form is submitted.
const drafts = () => (data.drafts ??= {});
let draftTimer;
function keepDraft(name, value) {
  drafts()[name] = value;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(save, 500);
}
const draftName = (el) =>
  ({
    profile: "profile:" + el.name,
    run: "tool:" + agent,
    reply: "reply:" + session?.id,
  })[el.form?.id];
const nav = [
  ["Overview", "layout-dashboard"],
  ["Applications", "briefcase-business"],
  ["Outreach", "send"],
  ["AI tools", "sparkles"],
  ["History", "rotate-ccw-clock"],
  ["Profile", "user-round"],
];
const heading = (title, sub, action = "") =>
  `<header><div><h1>${esc(title)}</h1><p>${esc(sub)}</p></div>${action}</header>`;
function render() {
  $("aside").innerHTML =
    `<div class="brand"><img src="icon.ico">Ray Prep</div><small>Workspace</small>${nav.map(([name, i], j) => (j === 3 ? "<small>Preparation</small>" : "") + btn("nav:" + name, name, i, page === name ? "active" : "")).join("")}
 <div class="spacer"></div>${btn("demo", demo() ? "Exit sample workspace" : "Try sample data", demo() ? "log-out" : "panels-top-left", "subtle")}
 ${btn("backup", "Local data", "database", "subtle")}
 <button data-do="config" class="model">${icon("cpu", 21)}<span>AI agent<b>${esc(agentName(state.config))}</b></span>${icon("chevrons-up-down", 15)}</button>`;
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
      Applications: tracker,
      Outreach: tracker,
      "AI tools": tools,
      History: historyPage,
      Profile: profile,
    }[page]();
}
function go(next) {
  page = next;
  query = filter = "";
  session = null;
  role = "";
  render();
  main.scrollTop = 0;
}
function cards(n) {
  return (
    '<div class="agents">' +
    agents
      .slice(0, n)
      .map(
        ([name, i, desc], j) =>
          `<button class="card tool c${j}" data-do="agent:${j}"><span class="tile">${icon(i, 21)}</span>${icon("arrow-up-right", 16)}<b>${name}</b><p>${desc}</p></button>`,
      )
      .join("") +
    "</div>"
  );
}
const steps = ["Saved", "Applied", "Screening", "Interview", "Offer"];
// Rejected and withdrawn roles keep the furthest stage they got to.
const update = (x, v) =>
  Object.assign(x, v, steps.includes(v.status) ? { reached: v.status } : {});
const reached = (x, stage) =>
  steps.indexOf(steps.includes(x.status) ? x.status : x.reached) >=
  steps.indexOf(stage);
const closed = ["Rejected", "Withdrawn", "Closed"];
const upcoming = () =>
  ["jobs", "people"]
    .flatMap((k) =>
      data[k]
        .filter((x) => x.due && !closed.includes(x.status))
        .map((x) => ({ ...x, k })),
    )
    .sort((a, b) => a.due.localeCompare(b.due));
function overview() {
  const jobs = data.jobs.filter((j) => j.status !== "Saved"),
    sent = data.people.filter((j) => j.status !== "Draft");
  const stats = [
    ["Applications", jobs, "briefcase-business"],
    ["Outreach", sent, "send"],
    [
      "Interviews",
      jobs.filter((j) => reached(j, "Interview")),
      "calendar-days",
    ],
    ["Offers", jobs.filter((j) => reached(j, "Offer")), "trophy"],
  ];
  const due = upcoming();
  return (
    heading(
      "Overview",
      date(day(), {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      }),
      btn("edit:jobs", "Add application", "plus", "primary"),
    ) +
    `<div class="stats">${stats.map(([label, items, i], j) => `<button data-do="stat:${j}" class="card stat c${j}"><span class="tile">${icon(i)}</span>${label}<strong>${items.length}</strong><p>${j < 2 ? "+" + items.filter((x) => x.date >= day(-6) && x.date <= day()).length + " in the last 7 days" : "Reached this stage"}</p></button>`).join("")}</div>
 ${!data.jobs.length && !data.people.length ? `<section class="welcome"><h2>Plan your next move</h2><p>Track a role, set a follow-up, or practice with an AI coach.</p>${btn("edit:jobs", "Track your first role", "briefcase-business")}${btn("demo", "Explore sample data", "arrow-right", "link")}</section>` : ""}
 <div class="split"><section class="card"><div class="row"><h2>Activity</h2><select aria-label="Activity period" id="period">${options(["Last 7 days", "Last 14 days", "Last 30 days"], "Last " + range + " days")}</select></div>
 <div class="legend"><i></i>Applications<i></i>Outreach</div>${chart(jobs, sent)}</section>
 <section class="card"><div class="row"><h2>Up next</h2>${btn("due", "View all", "chevron-right", "link")}</div>
 ${due.length ? due.slice(0, 4).map(reminder).join("") : `<div class="empty">${icon("calendar-check", 28)}<b>No upcoming tasks</b><p>Add a next step date to an application or outreach record.</p></div>`}</section></div>
 <div class="row section"><h2>AI tools</h2>${btn("nav:AI tools", "All tools", "arrow-right", "link")}</div>` +
    cards(4)
  );
}
function reminder(x) {
  return `<button class="remind" data-do="edit:${x.k}:${x.id}"><span class="badge">${esc((x.company[0] || "?").toUpperCase())}</span><span><b>${esc(x.company)}</b><p>${esc(x.next || (x.k === "jobs" ? x.status : "Follow up") + " · " + x.name)}</p></span><em class="${x.due <= day() ? "soon" : ""}">${x.due === day() ? "Today" : x.due === day(1) ? "Tomorrow" : date(x.due, x.due.slice(0, 4) !== day().slice(0, 4) ? { month: "short", day: "numeric", year: "numeric" } : undefined)}</em></button>`;
}
function chart(...series) {
  const days = Array.from({ length: range }, (_, i) => day(i - range + 1));
  const counts = days.map((d) =>
    series.map((list) => list.filter((x) => x.date === d).length),
  );
  const step = Math.max(1, Math.ceil(Math.max(...counts.flat()) / 4));
  return `<div class="chart">${[4, 3, 2, 1, 0].map((i) => `<div class="gridline" style="bottom:${25 * i}%"><span>${step * i}</span></div>`).join("")}${counts.map(([a, b], i) => `<div class="bars" title="${date(days[i])} · ${a} applications, ${b} outreach"><i style="height:${(25 * a) / step}%"></i><i style="height:${(25 * b) / step}%"></i><span>${range === 7 ? date(days[i], { weekday: "short" }) : i % Math.ceil(range / 7) ? "" : days[i].slice(-2)}</span></div>`).join("")}</div>`;
}
const key = () => (page === "Applications" ? "jobs" : "people");
const statuses = (k) => (k === "jobs" ? stages : contacts);
const reachedFilters = {
  "Reached interview": "Interview",
  "Reached offer": "Offer",
};
function tracker() {
  const jobs = key() === "jobs";
  return (
    heading(
      page,
      data[key()].length + " records",
      btn(
        "edit:" + key(),
        jobs ? "Add application" : "Add outreach",
        "plus",
        "primary",
      ),
    ) +
    `<div class="row filters"><input id="search" aria-label="Search" placeholder="Search by name, company or notes" value="${esc(query)}"><select id="filter" aria-label="Filter by status">${options(["All statuses", ...statuses(key()), ...(jobs ? Object.keys(reachedFilters) : [])], filter)}</select></div><section id="rows" class="card list">${rows()}</section>`
  );
}
function rows() {
  const list = data[key()]
    .filter(
      (x) =>
        (!filter ||
          (reachedFilters[filter]
            ? reached(x, reachedFilters[filter])
            : filter === x.status)) &&
        [x.name, x.company, x.notes]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  return list.length
    ? `<div class="record labels"><span>${key() === "jobs" ? "Role" : "Contact"}</span><span>Company</span><span>Status</span><span>Date</span><span>Next step</span></div>` +
        list
          .map(
            (x) =>
              `<button class="record" data-do="edit:${key()}:${x.id}"><b>${esc(x.name)}</b><span>${esc(x.company)}</span><em>${esc(x.status)}</em><span>${date(x.date)}</span><span>${date(x.due)}</span>${icon("chevron-right")}</button>`,
          )
          .join("")
    : '<div class="empty">No matching records</div>';
}
function modal(title, html, submit, action = "Save") {
  dialog.innerHTML = `<form><div class="row"><h2>${esc(title)}</h2>${btn("close", "Close", "x", "link")}</div>${html}<div class="error"></div>${submit ? `<footer>${btn("close", "Cancel")}<button class="primary">${action}</button></footer>` : ""}</form>`;
  dialog.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    if (submit) await submit(Object.fromEntries(new FormData(e.target)));
  };
  dialog.showModal();
}
function edit(k, id) {
  const x = data[k].find((r) => r.id === id) || {},
    jobs = k === "jobs";
  modal(
    (id ? "Edit " : "Add ") + (jobs ? "application" : "outreach"),
    field(
      jobs ? "Role" : "Contact name",
      "name",
      x.name,
      "text",
      'required pattern=".*\\S.*"',
    ) +
      field(
        "Company",
        "company",
        x.company,
        "text",
        'required pattern=".*\\S.*"',
      ) +
      '<div class="pair">' +
      select("Status", "status", statuses(k), x.status) +
      field(
        jobs ? "Applied or saved on" : "Sent or drafted on",
        "date",
        x.date || day(),
        "date",
        "required",
      ) +
      "</div>" +
      field(
        jobs ? "Job link (optional)" : "Channel or contact details",
        "channel",
        x.channel,
      ) +
      (jobs ? btn("open", "Open job link", "external-link", "link") : "") +
      area(jobs ? "Job description and notes" : "Notes", "notes", x.notes) +
      '<div class="pair">' +
      field("Next step", "next", x.next) +
      field("Next step date", "due", x.due, "date") +
      "</div>" +
      (id
        ? '<div class="row">' +
          btn("delete:" + k + ":" + id, "Delete", "trash-2", "danger") +
          btn(
            "prep:" + k + ":" + id,
            jobs ? "Save & prepare for interview" : "Save & draft message",
            "sparkles",
            "link",
          ) +
          "</div>"
        : ""),
    (v) => {
      if (id) update(x, v);
      else data[k].unshift(update({ id: uuid() }, v));
      commit();
    },
  );
}
function commit() {
  dialog.close();
  save();
  render();
}

async function configure() {
  modal("AI agent", '<div id="found">Looking for installed agents…</div>');
  const list = await api.agents();
  if (!$("#found")) return;
  const ready = (a) => a.installed && a.signedIn;
  const current =
    list.find((a) => a.name === state.config.provider) ||
    list.find(ready) ||
    list[0];
  modal(
    "AI agent",
    "<p>Ray Prep runs the agent you already have on this computer, with your own account. Your resume, job notes and messages are sent to that provider when you start a session.</p>" +
      '<div class="providers">' +
      list
        .map(
          (a) =>
            `<label class="provider"><input type="radio" name="provider" value="${a.name}" ${a === current ? "checked" : ""}><span><b>${a.name}</b>${ready(a) ? "<p>Ready</p>" : `<p>${a.installed ? "Not signed in. Run in a terminal:" : "Not installed. Run in a terminal:"} <code>${esc(a.installed ? a.login : a.install)}</code></p>`}</span></label>`,
        )
        .join("") +
      '</div><div id="models"></div>' +
      btn("config", "Check again", "refresh-cw", "link"),
    (v) => {
      if (!ready(list.find((a) => a.name === v.provider)))
        return toast("Set up " + v.provider + " first, then check again.");
      state.config = {
        provider: v.provider,
        model: v.model === "Default" ? "" : v.model,
      };
      dialog.close();
      save();
      sidebarRefresh();
      toast(v.provider + " selected");
    },
    "Use agent",
  );
  const showModels = () => {
    const a = list.find(
      (a) => a.name === $("dialog [name=provider]:checked").value,
    );
    $("#models").innerHTML = select(
      "Model",
      "model",
      ["Default", ...a.models],
      a.name === state.config.provider ? state.config.model : "",
    );
  };
  $(".providers").onchange = showModels;
  showModels();
}
function sidebarRefresh() {
  $(".model b").textContent = agentName(state.config);
  if ($("#modelName")) $("#modelName").textContent = agentName(state.config);
}
function profile() {
  return (
    heading(
      "Profile",
      "Save your background once for future coaching sessions.",
    ) +
    `<form id="profile" class="card stack">${field("Target role", "target", drafts()["profile:target"] ?? data.target)}
 ${upload()}${area("Resume", "resume", drafts()["profile:resume"] ?? data.resume, "Paste your resume or import a file above.")}${area("LinkedIn profile", "profile", drafts()["profile:profile"] ?? data.profile, "Paste your headline, About section and experience.")}
 <footer><button class="primary">Save profile</button></footer></form>`
  );
}
function upload() {
  return '<label>Import resume text<input id="file" type="file" accept=".pdf,.docx,.txt,.md"></label>';
}
async function readFile(file) {
  if (file.size > 12000000) throw Error("Choose a file under 12 MB.");
  if (/\.pdf$/i.test(file.name)) {
    const pdf = await import("./vendor/pdf.min.mjs");
    pdf.GlobalWorkerOptions.workerSrc = new URL(
      "./vendor/pdf.worker.min.mjs",
      import.meta.url,
    ).href;
    const loading = pdf.getDocument({
      data: await file.arrayBuffer(),
      isEvalSupported: false,
    });
    try {
      const doc = await loading.promise;
      let text = "";
      for (let i = 1; i <= doc.numPages; i++) {
        const content = await (await doc.getPage(i)).getTextContent();
        text +=
          content.items.map((t) => t.str + (t.hasEOL ? "\n" : " ")).join("") +
          "\n";
      }
      return text.trim();
    } finally {
      await loading.destroy();
    }
  }
  if (/\.docx$/i.test(file.name)) {
    const xml = fflate.unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (x) =>
        x.name === "word/document.xml" && x.originalSize < 20000000,
    })["word/document.xml"];
    const doc = new DOMParser().parseFromString(
      fflate.strFromU8(xml),
      "application/xml",
    );
    // Text boxes are stored twice, so skip the fallback copy.
    const text = (node) => {
      if (["mc:Fallback", "w:pPr"].includes(node.nodeName)) return "";
      if (node.nodeName === "w:t") return node.textContent;
      if (node.nodeName === "w:tab") return "\t";
      if (["w:br", "w:cr"].includes(node.nodeName)) return "\n";
      const inner = [...node.children].map(text).join("");
      return node.nodeName === "w:p" ? inner + "\n" : inner;
    };
    return text(doc.documentElement).trim();
  }
  return file.text();
}
const running = new Set();
function tools() {
  if (session) return conversation();
  if (agent === null)
    return (
      heading(
        "AI tools",
        "Choose a tool to start a session with your AI agent.",
      ) + cards(6)
    );
  const [title, , desc, label, action] = agents[agent];
  return (
    btn("nav:AI tools", "All tools", "arrow-left", "link") +
    heading(title, desc) +
    `<form id="run" class="card stack"><div class="row"><button type="button" data-do="config">${icon("cpu")}<span id="modelName">${esc(agentName(state.config))}</span></button>${btn("nav:Profile", "Edit profile", "user-round", "link")}</div>
 <label>Application context<select name="role"><option value="">General · ${esc(data.target || "No role selected")}</option>${data.jobs.map((j) => `<option value="${j.id}" ${role === j.id ? "selected" : ""}>${esc(j.name + " · " + j.company)}</option>`).join("")}</select></label>
 ${agent === 0 ? upload() : ""}${area(label, "input", drafts()["tool:" + agent] ?? (agent === 0 ? data.resume : agent === 1 ? data.profile : ""), "Paste text or add details here…")}
 <p>Sent to your selected agent's provider when you start: the text above, target role, selected job and notes${agent !== 0 && agent !== 5 ? " and saved resume" : ""}. Sessions are saved locally in History.</p>
 <footer><button class="primary">${icon("sparkles")}${action}</button></footer></form>`
  );
}
function historyPage() {
  return (
    heading("History", "Reopen a session or continue a conversation.") +
    `<section class="card list">${data.history.map((s) => `<button class="remind" data-do="session:${s.id}">${icon(agents[s.index][1])}<span><b>${esc(s.title)}</b><p>${esc(agentName(s.config))} · ${date(s.date)}</p></span><em>${running.has(s.id) ? "Running" : s.error ? "Paused" : "Open"}</em></button>`).join("") || '<div class="empty">Your AI sessions will appear here.</div>'}</section>`
  );
}
// Very long or malformed replies can stall the Markdown parser, so show those as text.
function markdown(text) {
  try {
    if (text.length > 20000) throw Error();
    return DOMPurify.sanitize(marked.parse(text), {
      ALLOWED_TAGS:
        "p strong em ol ul li h1 h2 h3 h4 hr br blockquote code pre table thead tr th td tbody".split(
          " ",
        ),
      ALLOWED_ATTR: [],
    });
  } catch {
    return `<pre>${esc(text)}</pre>`;
  }
}
function conversation() {
  const s = session,
    busy = running.has(s.id);
  return (
    btn("nav:History", "History", "arrow-left", "link") +
    heading(
      s.title,
      agentName(s.config) + " · " + date(s.date),
      busy
        ? btn("stop", "Stop", "square")
        : btn("delete:history:" + s.id, "Delete", "trash-2", "danger"),
    ) +
    s.messages
      .slice(1)
      .map((m, i) =>
        m.role === "user"
          ? `<details class="card"><summary>${i ? "Your reply" : "Session context"}</summary><pre>${esc(i ? m.content : JSON.stringify(JSON.parse(m.content), null, 2))}</pre></details>`
          : `<article class="card">${markdown(m.content)}</article>`,
      )
      .join("") +
    (busy
      ? `<div class="card pending">Waiting for ${esc(s.config.provider)}… You can open another tool while it runs.</div>`
      : s.error
        ? `<section class="card stack"><p>${esc(s.error)}</p>${btn("retry", "Retry with selected agent", "refresh-cw")}</section>`
        : `<form id="reply" class="stack">${area("Your reply", "answer", drafts()["reply:" + s.id], "Ask a follow-up or answer the question…")}<footer>${btn("copy", "Copy last response", "copy")}<button class="primary">Send reply</button></footer></form>`)
  );
}
async function generate(s) {
  if (running.has(s.id)) return;
  running.add(s.id);
  s.error = "Interrupted. Retry to continue.";
  save();
  render();
  main.scrollTop = main.scrollHeight;
  const answer = await api
    .model(s.config, s.id, s.messages)
    .catch((e) => ({ error: e.message }));
  running.delete(s.id);
  s.error = answer.error || "";
  if (!s.error) s.messages.push({ role: "assistant", content: answer });
  save();
  if (session === s || page === "History") {
    render();
    if (session === s) main.scrollTop = main.scrollHeight;
  } else if (data.history.includes(s))
    toast(s.title + (s.error ? " paused" : " ready in History"));
}
function backup() {
  modal(
    "Local data",
    "<p>Your profile, records and AI conversations are stored on this computer in plain text. Backups include your personal workspace and agent choice. Sample data is excluded.</p>" +
      btn("export", "Export backup", "download") +
      '<label>Restore a backup<input id="restore" type="file" accept=".json"></label>',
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
document.addEventListener("change", async (e) => {
  const el = e.target;
  if (el.id === "period") {
    range = parseInt(el.value.split(" ")[1]);
    render();
  }
  if (el.id === "filter") {
    filter = el.selectedIndex ? el.value : "";
    $("#rows").innerHTML = rows();
  }
  if (el.id === "file" && el.files.length) {
    const target = el.form.querySelector("textarea");
    try {
      const text = await readFile(el.files[0]);
      if (!text.trim()) throw Error();
      target.value = text;
      keepDraft(draftName(target), text);
      toast("Text imported. Review it before continuing.");
    } catch (err) {
      console.error(err);
      toast("Could not read the document. Paste the text instead.");
    }
  }
  if (el.id === "restore" && el.files.length) {
    try {
      const v = JSON.parse(await el.files[0].text());
      validate(v);
      if (running.size) return toast("Finish running sessions first.");
      modal(
        "Replace personal workspace?",
        "<p>This replaces all your records, profile, sessions and settings with this backup.</p>",
        () => {
          state.real = v.real;
          state.config = agentConfig(v.config);
          data = state.real;
          dialog.close();
          save();
          go("Overview");
        },
        "Replace data",
      );
    } catch {
      toast("Invalid Ray Prep backup.");
    }
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    query = e.target.value;
    $("#rows").innerHTML = rows();
  }
  if (e.target.type !== "file" && draftName(e.target))
    keepDraft(draftName(e.target), e.target.value);
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  if (e.target.id === "profile") {
    Object.assign(data, v);
    // The checkers start from the profile, so drop their older drafts too.
    for (const name of Object.keys(drafts()))
      if (/^(profile:|tool:[01]$)/.test(name)) delete drafts()[name];
    save();
    toast("Profile saved");
  }
  if (e.target.id === "run") {
    if (!state.config.provider) return configure();
    if (!v.input.trim() && ![2, 4].includes(agent))
      return toast("Add text before starting.");
    const job = data.jobs.find((j) => j.id === v.role);
    session = {
      index: agent,
      id: uuid(),
      title: agents[agent][0] + (job ? " · " + job.company : ""),
      config: { ...state.config },
      date: day(),
      messages: prompt(agent, v.input, job, data),
    };
    data.history.unshift(session);
    delete drafts()["tool:" + agent];
    generate(session);
  }
  if (e.target.id === "reply" && v.answer.trim()) {
    session.messages.push({ role: "user", content: v.answer });
    delete drafts()["reply:" + session.id];
    generate(session);
  }
});
document.addEventListener("click", async (e) => {
  const button = e.target.closest("[data-do]");
  if (!button) return;
  const [op, k, id] = button.dataset.do.split(":");
  switch (op) {
    case "nav":
      agent = null;
      go(k);
      break;
    case "stat":
      go(k === "1" ? "Outreach" : "Applications");
      filter = { 2: "Reached interview", 3: "Reached offer" }[k] || "";
      render();
      break;
    case "edit":
      edit(k, id);
      break;
    case "demo":
      data = demo() ? state.real : (state.sample ??= example());
      go("Overview");
      save();
      break;
    case "due":
      modal(
        "Next steps",
        upcoming().map(reminder).join("") ||
          "<p>Add a next step date to any record to see it here.</p>",
      );
      break;
    case "delete":
      modal(
        "Delete this record?",
        "<p>This action cannot be undone.</p>",
        () => {
          data[k] = data[k].filter((x) => x.id !== id);
          if (k === "history") {
            delete drafts()["reply:" + id];
            session = null;
            page = "History";
          }
          commit();
        },
        "Delete",
      );
      break;
    case "dismiss":
      notice = "";
      render();
      break;
    case "open":
      if (!(await api.open($("dialog [name=channel]").value.trim())))
        toast("Enter a full link that starts with https://");
      break;
    case "close":
      dialog.close();
      break;
    case "agent":
      agent = Number(k);
      go("AI tools");
      break;
    case "prep": {
      const form = $("dialog form");
      if (!form.reportValidity()) return;
      const x = data[k].find((x) => x.id === id);
      update(x, Object.fromEntries(new FormData(form)));
      save();
      dialog.close();
      agent = k === "jobs" ? 4 : 3;
      go("AI tools");
      if (k === "jobs") $("#run select").value = id;
      else {
        const el = $("#run textarea");
        el.value = x.name + " at " + x.company + "\n" + x.notes;
        keepDraft(draftName(el), el.value);
      }
      break;
    }
    case "config":
      configure();
      break;
    case "session":
      session = data.history.find((s) => s.id === k);
      page = "AI tools";
      render();
      main.scrollTop = main.scrollHeight;
      break;
    case "retry":
      session.config = { ...state.config };
      generate(session);
      break;
    case "stop":
      api.cancel(session.id);
      break;
    case "copy":
      await navigator.clipboard.writeText(session.messages.at(-1).content);
      toast("Copied response");
      break;
    case "backup":
      backup();
      break;
    case "export":
      if (await api.export({ real: state.real, config: state.config }))
        toast("Backup exported");
      break;
  }
});
render();
