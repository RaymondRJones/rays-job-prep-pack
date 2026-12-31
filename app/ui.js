import icons from "./vendor/icons.js";
import version from "./vendor/version.js";
import { validateBackup } from "./backup.js";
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
const output = $("output");
let timer, undo;
function toast(msg, onUndo) {
  clearTimeout(timer);
  undo = onUndo;
  output.innerHTML = esc(msg) + (undo ? btn("undo", "Undo") : "");
  // An open dialog covers the page, so the message has to sit inside it.
  (dialog.open ? dialog : document.body).append(output);
  timer = setTimeout(() => (output.innerHTML = ""), undo ? 8000 : 4200);
}
dialog.onclose = () => document.body.append(output);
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
let data = state.real,
  page = "Overview",
  agent = 0,
  session,
  filter = "",
  query = "",
  range = 7;
const demo = () => data !== state.real;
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
    toast("Save failed. Export a backup before closing.");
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
// Unsaved text is kept with the workspace until its form is submitted.
const drafts = () => (data.drafts ??= {});
let draftTimer;
function keepDraft(name, value) {
  drafts()[name] = value;
  revision++;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(save, 500);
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
  ["Applications", "briefcase-business"],
  ["Outreach", "send"],
  ["AI tools", "sparkles"],
  ["History", "rotate-ccw-clock"],
  ["Profile", "user-round"],
];
const heading = (title, sub, action = "", eyebrow = "") =>
  `<header><div>${eyebrow ? `<small>${esc(eyebrow)}</small>` : ""}<h1>${esc(title)}</h1><p>${esc(sub)}</p></div>${action}</header>`;
function render() {
  // Rebuilding the sidebar drops keyboard focus, so put it back afterwards.
  const focused = $("aside").contains(document.activeElement)
    ? document.activeElement.dataset.do
    : "";
  $("aside").innerHTML =
    `<div class="brand"><img src="icon.svg" alt=""><div>RayJobPrep<span class="version">v${esc(version)}</span></div></div><small>Workspace</small>${nav.map(([name, i], j) => (j === 3 ? "<small>Preparation</small>" : "") + btn("nav:" + name, name, i, page === name ? "active" : "")).join("")}
 <div class="spacer"></div>${btn("demo", demo() ? "Exit sample data" : "Try sample data", demo() ? "log-out" : "panels-top-left", "subtle")}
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
  $("aside .active")?.setAttribute("aria-current", "page");
  if (focused) $(`aside [data-do="${focused}"]`)?.focus();
}
function go(next) {
  page = next;
  query = filter = "";
  session = null;
  render();
  main.scrollTop = 0;
}
function cards(n) {
  return (
    `<div class="agents n${n}">` +
    agents
      .slice(0, n)
      .map(
        ([name, i, desc], j) =>
          `<button class="card tool c${j}" data-do="agent:${j}"><span class="tile">${icon(i, 21)}</span>${icon("arrow-right", 16)}<b>${name}</b><p>${desc}</p></button>`,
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
    ["applications", jobs],
    ["outreach", sent],
    ["interviews", jobs.filter((j) => reached(j, "Interview"))],
    ["offers", jobs.filter((j) => reached(j, "Offer"))],
  ];
  const due = upcoming(),
    now = due.filter((x) => x.due <= day()).length;
  return (
    heading(
      "Overview",
      now
        ? now +
            (now === 1 ? " next step needs" : " next steps need") +
            " you today."
        : due.length
          ? "Nothing due today. Your next step is " + date(due[0].due) + "."
          : "Track every role and always know your next step.",
      btn("edit:jobs", "Add application", "plus", "primary"),
      date(day(), { weekday: "long", month: "long", day: "numeric" }),
    ) +
    `<div class="stats">${stats.map(([label, items], j) => `<button data-do="stat:${j}" class="stat"><strong>${items.length}</strong>${items.length === 1 ? label.replace(/s$/, "") : label}<p>${j < 2 ? items.filter((x) => x.date >= day(-6) && x.date <= day()).length + " in the last 7 days" : jobs.length ? Math.round((100 * items.length) / jobs.length) + "% of applications" : "None yet"}</p></button>`).join("")}</div>
 ${!data.jobs.length && !data.people.length ? welcome() : ""}
 <div class="split"><section class="card"><div class="row"><h2>Activity</h2><select aria-label="Activity period" id="period">${options(["Last 7 days", "Last 14 days", "Last 30 days"], "Last " + range + " days")}</select></div>
 <div class="legend"><i></i>Applications<i></i>Outreach</div>${chart(jobs, sent)}</section>
 <section class="card"><div class="row"><h2>Up next</h2>${due.length > 4 ? btn("due", "View all " + due.length, "", "link") : ""}</div>
 ${due.length ? due.slice(0, 4).map(reminder).join("") : `<div class="empty">${icon("calendar-check", 28)}<b>No upcoming tasks</b><p>Add a next step date to an application or outreach record.</p></div>`}</section></div>
 <div class="row section"><h2>AI tools</h2>${btn("nav:AI tools", "All tools", "arrow-right", "link")}</div>` +
    cards(4)
  );
}
const badge = (status) =>
  `<em class="s-${esc(status).toLowerCase()}">${esc(status)}</em>`;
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
      "edit:jobs",
      "Track your first role",
      "Add its job description to practice for it.",
      false,
    ],
  ];
  const next = path.findIndex((step) => !step[3]);
  return `<section class="card welcome"><div><small>Get started</small><h2>Three steps to a focused job search.</h2><p>Your data stays on this computer. Prefer to look around first?</p>${btn("demo", "Explore sample data")}</div><div class="path">${path.map(([action, title, text, done], i) => `<button data-do="${action}" class="${done ? "done" : i === next ? "next" : ""}"><i>${done ? icon("check", 12) : ""}</i><span><b>${title}</b><p>${text}</p></span>${done ? "<em>Done</em>" : icon("arrow-right", 16)}</button>`).join("")}</div></section>`;
}
function reminder(x) {
  return `<div class="line"><button class="remind" data-do="edit:${x.k}:${x.id}"><span class="badge">${esc((x.company[0] || "?").toUpperCase())}</span><span><b>${esc(x.company)}</b><p>${esc(x.next || (x.k === "jobs" ? x.status : "Follow up") + " · " + x.name)}</p></span><em class="${x.due < day() ? "late" : x.due === day() ? "soon" : ""}">${x.due < day() ? "Overdue" : x.due === day() ? "Today" : x.due === day(1) ? "Tomorrow" : date(x.due, x.due.slice(0, 4) !== day().slice(0, 4) ? { month: "short", day: "numeric", year: "numeric" } : undefined)}</em></button><button class="open" data-do="done:${x.k}:${x.id}" aria-label="Mark done: ${esc(x.next || x.company)}" title="Mark done">${icon("check", 16)}</button></div>`;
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
      data[key()].length +
        (jobs ? " application" : " contact") +
        (data[key()].length === 1 ? "" : "s"),
      btn(
        "edit:" + key(),
        jobs ? "Add application" : "Add outreach",
        "plus",
        "primary",
      ),
    ) +
    `<div class="row filters"><div class="tabs">${tabs()}</div><label class="search">${icon("search", 16)}<input id="search" aria-label="Search" placeholder="Search name, company or notes" value="${esc(query)}"></label></div><section id="rows" class="card list">${rows()}</section>`
  );
}
function tabs() {
  const list = data[key()];
  const count = (status) => list.filter((x) => x.status === status).length;
  return [
    ["", "All", list.length],
    ...statuses(key()).map((status) => [status, status, count(status)]),
    ...(reachedFilters[filter]
      ? [
          [
            filter,
            filter,
            list.filter((x) => reached(x, reachedFilters[filter])).length,
          ],
        ]
      : []),
  ]
    .filter(([value, , n]) => n || value === filter)
    .map(
      ([value, label, n]) =>
        `<button type="button" data-do="filter:${value}" aria-pressed="${value === filter}">${label}<span>${n}</span></button>`,
    )
    .join("");
}
function rows() {
  const k = key();
  if (!data[k].length)
    return k === "jobs"
      ? blank(
          "briefcase-business",
          "No applications yet",
          "Save a role you like or log one you have applied to.",
          btn("edit:jobs", "Add application", "plus"),
        )
      : blank(
          "send",
          "No outreach yet",
          "Log a recruiter or referral message and set a follow-up date.",
          btn("edit:people", "Add outreach", "plus"),
        );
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
    ? `<div class="record labels"><span>${k === "jobs" ? "Role" : "Contact"}</span><span>Company</span><span>Status</span><span>Date</span><span>Next step</span></div>` +
        list
          .map(
            (x) =>
              `<div class="line"><button class="record" data-do="edit:${k}:${x.id}"><b>${esc(x.name)}</b><span>${esc(x.company)}</span>${badge(x.status)}<span>${date(x.date)}</span><span>${esc([x.due && date(x.due), x.next].filter(Boolean).join(" · ") || "—")}</span></button>${link(k, x.channel) ? `<button class="open" data-do="open:${k}:${x.id}" aria-label="Open link for ${esc(x.name + " at " + x.company)}" title="${esc(link(k, x.channel))}">${icon("external-link", 16)}</button>` : ""}</div>`,
          )
          .join("")
    : blank("search", "No matches", "Try another search or status.");
}
function modal(title, html, submit, action = "Save") {
  dialog.innerHTML = `<form><div class="row"><h2>${esc(title)}</h2>${btn("close", "Close", "x", "link")}</div><div class="body">${html}</div>${submit ? `<footer>${btn("close", "Cancel")}<button class="primary">${action}</button></footer>` : ""}</form>`;
  dialog.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    if (submit) await submit(Object.fromEntries(new FormData(e.target)));
  };
  dialog.showModal();
}
function edit(k, id) {
  const jobs = k === "jobs",
    record = data[k].find((r) => r.id === id),
    draft = `record:${k}:${id || "new"}:`,
    kept = Object.keys(drafts()).filter((name) => name.startsWith(draft)),
    x = { ...record };
  for (const name of kept) x[name.slice(draft.length)] = drafts()[name];
  modal(
    (id ? "Edit " : "Add ") + (jobs ? "application" : "outreach"),
    (kept.length
      ? `<div class="notice">Your unsaved changes are back.${btn(`discard:${k}:${id || ""}`, "Discard")}</div>`
      : "") +
      field(
        jobs ? "Role" : "Contact name",
        "name",
        x.name,
        "text",
        'required autofocus pattern=".*\\S.*"',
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
      '<div class="with">' +
      field(
        jobs ? "Job link (optional)" : "Channel or contact details",
        "channel",
        x.channel,
      ) +
      (jobs ? btn("open:jobs", "Open", "external-link") : "") +
      "</div>" +
      (jobs
        ? `<div class="simplify">${btn("simplify:jobs", "Open in Chrome for Simplify", "external-link")}<p>Autofill with Simplify Copilot, review and submit in Chrome. Then update the status and date here.</p></div>`
        : "") +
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
      v.channel = link(k, v.channel) || v.channel;
      if (id) update(record, v);
      else data[k].unshift(update({ id: uuid() }, v));
      dropDrafts(draft);
      commit();
    },
  );
  const form = dialog.querySelector("form");
  form.id = "record";
  form.dataset.draft = draft;
}
const allDue = () =>
  modal(
    "Next steps",
    `<div>${upcoming().map(reminder).join("") || "<p>Add a next step date to any record to see it here.</p>"}</div>`,
  );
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
    "<p>RayJobPrep runs the agent you already have on this computer, with your own account. Your resume, job notes and messages are sent to that provider when you start a session.</p>" +
      '<div class="providers">' +
      list
        .map(
          (a) =>
            `<label class="provider"><input type="radio" name="provider" value="${a.name}" ${a === current ? "checked" : ""}><span><b>${a.name}</b>${ready(a) ? "<p>Configured</p>" : `<p>${a.installed ? "Not signed in. Run in a terminal:" : "Not installed. Run in a terminal:"} <code>${esc(a.installed ? a.login : a.install)}</code></p>`}</span></label>`,
        )
        .join("") +
      '</div><div id="models"></div><p>Testing sends one short test prompt through the selected CLI. No workspace data is included. Provider usage may apply.</p>' +
      btn("testAgent", "Test connection", "send") +
      '<p id="connection" role="status"></p>' +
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
    $('[data-do="testAgent"]').disabled = !ready(a);
    $("#connection").textContent = "";
    $("#models").innerHTML = select(
      "Model",
      "model",
      ["Default", ...a.models],
      a.name === state.config.provider ? state.config.model : "",
    );
  };
  $(".providers").onchange = showModels;
  $("#models").onchange = () => ($("#connection").textContent = "");
  showModels();
}
async function testAgent(button) {
  const form = button.form;
  const status = $("#connection");
  const { provider, model } = Object.fromEntries(new FormData(form));
  const config = { provider, model: model === "Default" ? "" : model };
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
  }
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
      if (doc.numPages > 100) throw Error("PDF page limit");
      let text = "";
      for (let i = 1; i <= doc.numPages; i++) {
        const content = await (await doc.getPage(i)).getTextContent();
        text +=
          content.items.map((t) => t.str + (t.hasEOL ? "\n" : " ")).join("") +
          "\n";
        if (text.length > 500000) throw Error("Document text limit");
      }
      return text.trim();
    } finally {
      await loading.destroy();
    }
  }
  if (/\.docx$/i.test(file.name)) {
    let found = false;
    const xml = fflate.unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (x) => {
        if (x.name !== "word/document.xml") return false;
        if (found || x.originalSize > 8000000)
          throw Error("Invalid document size");
        found = true;
        return true;
      },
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
  const role = drafts()["role:" + agent];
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
    `<section class="card list">${data.history.map((s) => `<button class="remind" data-do="session:${s.id}">${icon(agents[s.index][1])}<span><b>${esc(s.title)}</b><p>${esc(agentName(s.config))} · ${date(s.date)}</p></span>${badge(running.has(s.id) ? "Running" : s.error ? "Paused" : "Ready")}</button>`).join("") || blank("sparkles", "No sessions yet", "Your AI sessions are saved here so you can pick them up again.", btn("nav:AI tools", "Choose a tool", "arrow-right"))}</section>`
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
        : `<form id="reply" class="stack">${area("Your reply", "answer", drafts()["reply:" + s.id], "Ask a follow-up or answer the question…")}<footer>${btn("copy", "Copy last response", "copy")}<button class="primary" title="Ctrl+Enter or Command+Enter">Send reply</button></footer></form>`)
  );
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
    "<p>Your workspace and recovery copy are encrypted. Encrypted backups only open with this account on this computer. Backups include drafts and history and exclude sample data.</p>" +
      btn("export", "Export encrypted backup", "download") +
      "<p>To move to another PC, export a readable JSON file. Anyone with that file can see your personal information.</p>" +
      btn("export:portable", "Export unencrypted JSON", "download") +
      (canUndoRestore
        ? btn("undoRestore", "Undo last restore", "rotate-ccw")
        : "") +
      '<label>Restore a trusted backup<input id="restore" type="file" accept=".json,.rjp"></label>',
  );
}

function confirmRestore(v) {
  validateBackup(v);
  if (running.size) return toast("Finish running sessions first.");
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
        clearTimeout(draftTimer);
        await api.replaceWorkspace(state, v.real);
        canUndoRestore = true;
        savedRevision = revision;
        state.real = v.real;
        data = state.real;
        dialog.close();
        go("Overview");
        toast("Workspace restored. Undo is available in Local data.");
      } catch {
        save();
        toast("Restore failed. Check available storage.");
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
let importRevision = 0;
document.addEventListener("change", async (e) => {
  const el = e.target;
  if (el.id === "period") {
    range = parseInt(el.value.split(" ")[1]);
    render();
  }
  if (el.id === "file") {
    const revision = ++importRevision;
    if (!el.files.length) return;
    const target = el.form.querySelector("textarea");
    const current = () => revision === importRevision && target.isConnected;
    try {
      const text = await readFile(el.files[0]);
      if (!current()) return;
      if (text.length > 500000)
        return toast("Choose a document with at most 500,000 characters.");
      if (!text.trim()) throw Error();
      target.value = text;
      keepDraft(draftName(target), text);
      toast("Text imported. Review it before continuing.");
    } catch (err) {
      if (!current()) return;
      console.error(err);
      toast(
        "Import failed. Use a file under 12 MB and at most 100 PDF pages, or paste the text.",
      );
    }
  }
  if (el.id === "restore" && el.files.length) {
    try {
      const file = el.files[0];
      if (file.size > 64 * 1024 * 1024) return toast("Backup exceeds 64 MiB.");
      const v = await api.restore(new Uint8Array(await file.arrayBuffer()));
      if (el.isConnected && dialog.open) confirmRestore(v);
    } catch {
      toast(
        "Invalid RayJobPrep backup. Encrypted files only open with the original account and computer.",
      );
    }
  }
});
document.addEventListener("input", (e) => {
  if (e.target.matches('textarea[name="resume"], #run textarea'))
    importRevision++;
  if (e.target.id === "search") {
    query = e.target.value;
    $("#rows").innerHTML = rows();
  }
  if (e.target.type !== "file" && draftName(e.target))
    keepDraft(draftName(e.target), e.target.value);
});
document.addEventListener("keydown", (e) => {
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
  if (e.target.id === "profile") {
    Object.assign(data, v);
    // The checkers start from the profile, so drop their older drafts too.
    for (const name of Object.keys(drafts()))
      if (/^(profile:|tool:[01]$)/.test(name)) delete drafts()[name];
    save().then((ok) => {
      if (ok) toast("Profile saved");
    });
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
    delete drafts()["role:" + agent];
    generate(session);
  }
  if (e.target.id === "reply" && v.answer.trim()) {
    continueSession(v.answer);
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
    case "filter":
      filter = k;
      $(".tabs").innerHTML = tabs();
      $("#rows").innerHTML = rows();
      $(`.tabs [data-do="filter:${k}"]`).focus();
      break;
    case "edit":
      edit(k, id);
      break;
    case "done": {
      const x = data[k].find((x) => x.id === id),
        { due, next } = x;
      const refresh = () => {
        save();
        render();
        if (dialog.open) allDue();
      };
      Object.assign(x, { due: "", next: "" });
      refresh();
      toast("Done: " + (next || x.company), () => {
        Object.assign(x, { due, next });
        refresh();
      });
      break;
    }
    case "undo":
      undo();
      toast("Restored");
      break;
    case "demo":
      data = demo() ? state.real : (state.sample ??= example());
      go("Overview");
      save();
      break;
    case "due":
      allDue();
      break;
    case "delete":
      modal(
        "Delete this record?",
        "<p>This action cannot be undone.</p>",
        () => {
          data[k] = data[k].filter((x) => x.id !== id);
          dropDrafts(`record:${k}:${id}:`);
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
    case "simplify":
    case "open": {
      const chrome = op === "simplify";
      const value = id
        ? data[k].find((x) => x.id === id).channel
        : $("dialog [name=channel]").value;
      const result = await api.open(
        link(k, value) || value,
        chrome ? "chrome" : "default",
      );
      if (!result) toast("Enter a full link that starts with https://");
      else if (result !== true)
        toast(
          chrome
            ? "Couldn’t open Google Chrome. Copy the job link into the Chrome profile with Simplify Copilot."
            : "Couldn’t open your browser. Copy the link into your browser.",
        );
      else if (chrome)
        toast("After you submit, update the status and date here and save.");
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
      agent = Number(k);
      go("AI tools");
      break;
    case "prep": {
      const form = $("dialog form");
      if (!form.reportValidity()) return;
      const x = data[k].find((x) => x.id === id);
      const v = Object.fromEntries(new FormData(form));
      v.channel = link(k, v.channel) || v.channel;
      update(x, v);
      dropDrafts(form.dataset.draft);
      save();
      dialog.close();
      agent = k === "jobs" ? 4 : 3;
      go("AI tools");
      if (k === "jobs") {
        $("#run select").value = id;
        keepDraft("role:" + agent, id);
      } else {
        $("#run select").value = "";
        delete drafts()["role:" + agent];
        const el = $("#run textarea");
        el.value = x.name + " at " + x.company + "\n" + x.notes;
        keepDraft(draftName(el), el.value);
      }
      break;
    }
    case "config":
      configure();
      break;
    case "testAgent":
      testAgent(button);
      break;
    case "session":
      session = data.history.find((s) => s.id === k);
      page = "AI tools";
      render();
      main.scrollTop = main.scrollHeight;
      break;
    case "retry":
      continueSession();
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
    case "undoRestore":
      try {
        const original = await api.beforeRestore();
        if (dialog.open && button.isConnected) confirmRestore(original);
      } catch {
        toast("Unable to open the previous workspace.");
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
        toast(
          "Export failed. Choose a different location and keep the backup under 64 MiB.",
        );
      }
      break;
  }
});
render();
