// The sidebar, moving between pages and drawing the open one.
import version from "./vendor/version.js";
import { example } from "./data.js";
import { on } from "./actions.js";
import {
  $,
  btn,
  dialog,
  esc,
  icon,
  land,
  lock,
  main,
  shortcut,
} from "./dom.js";
import { listFilter, listSort, reset } from "./filters.js";
import { forget, hide } from "./messages.js";
import {
  agentName,
  data,
  demo,
  editing,
  notice,
  page,
  query,
  queue,
  running,
  save,
  set,
  state,
  unseen,
} from "./state.js";

// An Undo action that saves and redraws after putting things back.
export const undoable = (back) => [
  [
    "Undo",
    () => {
      back();
      save();
      render();
    },
  ],
];
export const nav = [
  ["Overview", "layout-dashboard"],
  ["Apply", "rocket"],
  ["Applications", "briefcase-business"],
  ["Outreach", "send"],
  ["AI tools", "sparkles"],
  ["Stories", "book-open"],
  ["History", "rotate-ccw-clock"],
  ["Profile", "user-round"],
];
export function sidebar() {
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
 ${lock()}
 <button type="button" data-do="config" class="model">${icon("cpu")}<span>AI agent<b>${esc(agentName(state.config) + (state.config.provider && !state.config.model ? " · Choose a model" : ""))}</b></span>${icon("chevrons-up-down", 14)}</button>`;
  $("aside .active")?.setAttribute("aria-current", "page");
  if (focused) $(`aside [data-do="${focused}"]`)?.focus();
}
// Remember what has focus inside an element that is about to be redrawn.
export function hold(root) {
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
  // An answer can arrive while someone is still typing the next message.
  const caret =
    (el.id === "search" || el.form?.id === "reply") && el.selectionStart;
  return () => {
    const next = (at && root.querySelector(area + at)) || main;
    next.focus({ preventScroll: true });
    if (caret !== false) next.setSelectionRange?.(caret, caret);
  };
}
// Each page's name and the function that returns its markup.
export const pages = {};
// Functions that return a notice to show above the page, or "".
export const notices = [];
// What runs after a page is drawn, before and after focus is put back.
export const drawn = [],
  settled = [];
export function render() {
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
    notices.map((show) => show()).join("") +
    pages[page]();
  for (const run of drawn) run();
  restore();
  for (const run of settled) run();
}
export function go(next) {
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
export const searchBox = (hint) =>
  `<label class="search">${icon("search")}<input id="search" type="search" aria-label="${hint}" placeholder="${hint}" value="${esc(query)}"></label>`;
export function commit() {
  hide();
  dialog.className = "";
  dialog.close();
  save();
  render();
}
export function tick() {
  for (const el of document.querySelectorAll("[data-since]")) {
    const n = Math.floor((Date.now() - el.dataset.since) / 1000);
    el.textContent = Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
  }
}
setInterval(tick, 1000);
on({
  nav(k) {
    set({ agent: null });
    go(k);
  },
  dismiss() {
    set({ notice: "" });
    render();
  },
  demo() {
    if (dialog.open) dialog.close();
    forget();
    set({ data: demo() ? state.real : (state.sample ??= example()) });
    go("Overview");
    save();
  },
});
