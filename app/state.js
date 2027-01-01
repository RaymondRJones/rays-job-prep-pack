// The open workspace and what is on screen. This is the only place that
// changes these values, and the only one that loads and saves them.
import { agents, empty } from "./data.js";
import { $, main } from "./dom.js";
import { problem } from "./messages.js";

const providers = ["Claude Code", "Codex", "Gemini"];
// Earlier versions saved a short name that could mean a different model later.
const exact = {
  sonnet: "claude-sonnet-5-5",
  opus: "claude-opus-5-5",
  haiku: "claude-haiku-5-5",
  fable: "claude-fable-5-1",
};
const agentConfig = (c) =>
  providers.includes(c?.provider)
    ? {
        provider: c.provider,
        model:
          (c.provider === "Claude Code" && exact[c.model]) || c.model || "",
      }
    : { provider: "", model: "" };
// "claude-sonnet-5-5" reads as "Sonnet 5.5". Old sessions may say "sonnet".
export const modelName = (id) => {
  const [, name, version = ""] =
    /^claude-([a-z]+)((?:-\d{1,2}){1,2})$/.exec(id) ??
    /^([a-z]+)$/.exec(id) ??
    [];
  return name
    ? name[0].toUpperCase() +
        name.slice(1) +
        version.replace("-", " ").replace("-", ".")
    : id;
};
export const agentName = (c) =>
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
export let notice = "";
export let state = valid(loaded.current);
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
export let data = state.real,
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
export let resumeFile = null,
  newFile = null;
// Records ticked in the list, the last one ticked, and how many rows to draw.
export const picked = new Set();
export let lastPick,
  limit = 200;
// Long profile texts opened for editing instead of shown as a page.
export const editing = new Set();
// Sessions that finished while another page was open.
export const unseen = new Set();
// Running session IDs and when each one started.
export const running = new Map();
// Sessions started together wait here and run one at a time.
export let queue = [];
// Why the queue is not moving: what to say, when the plan's limit resets and
// whether to continue by itself then. Null while it runs.
export let paused = null;
export const demo = () => data !== state.real;
export const prefs = () => (demo() ? samplePrefs : state.prefs);
export function keepPref(name, value) {
  prefs()[name][page] = value;
  save();
}
let revision = 0,
  savedRevision = 0,
  canUndoRestore = loaded.canUndoRestore;
export { revision, canUndoRestore };
export async function save() {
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
export function set(next) {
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
    paused = paused,
    notice = notice,
    limit = limit,
    lastPick = lastPick,
    ...other
  } = next);
  const [unknown] = Object.keys(other);
  if (unknown) throw Error("Unknown state: " + unknown);
}
// Unsaved text is kept with the workspace until its form is submitted.
export const drafts = () => (data.drafts ??= {});
let draftTimer;
export function keepDraft(name, value) {
  drafts()[name] = value;
  if (name.startsWith("record:") && $("#edited")) $("#edited").hidden = false;
  saveSoon();
}
// For typing, which would otherwise save on every key.
export function saveSoon() {
  revision++;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(save, 500);
}
// A failed restore leaves the open workspace as it was.
export async function replaceWorkspace(real) {
  clearTimeout(draftTimer);
  await api.replaceWorkspace(state, real);
  canUndoRestore = true;
  savedRevision = revision;
  state.real = real;
  data = state.real;
}
export const draftName = (el) =>
  ({
    profile: "profile:" + el.name,
    run: ({ role: "role:", version: "version:" }[el.name] ?? "tool:") + agent,
    reply: "reply:" + session?.id,
    story: `story:${el.form?.dataset.id}:${el.name}`,
    version: `resume:${el.form?.dataset.id}:${el.name}`,
    record: el.form?.dataset.draft + el.name,
  })[el.form?.id];
export const dropDrafts = (prefix) => {
  for (const name of Object.keys(drafts()))
    if (name.startsWith(prefix)) delete drafts()[name];
};
// Setup runs from resume to agent to first role without going back to Overview.
export const starting = () =>
  !demo() && !data.jobs.length && !data.people.length;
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
document.addEventListener("input", (e) => {
  if (!["file", "checkbox"].includes(e.target.type) && draftName(e.target))
    keepDraft(draftName(e.target), e.target.value);
});
