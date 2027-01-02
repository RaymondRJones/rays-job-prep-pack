// Starts the app: creates each feature, hands it the helpers it needs from the
// others, and lists the pages. See ARCHITECTURE.md.
import { duplicateOf, isAbout, update } from "./records.js";
import { on } from "./actions.js";
import { createAgent } from "./agent.js";
import { createAssist } from "./assist.js";
import { createApply } from "./apply.js";
import { createChanges } from "./changes.js";
import { createConversation } from "./conversation.js";
import { createDetails } from "./details.js";
import { createDocuments } from "./documents.js";
import {
  $,
  action,
  ago,
  blank,
  btn,
  dialog,
  dueLabel,
  esc,
  heading,
  icon,
  land,
  link,
  lock,
  main,
  options,
  say,
} from "./dom.js";
import { createEditor } from "./editor.js";
import { dupes, statuses } from "./filters.js";
import { createHistory } from "./history.js";
import { createHub } from "./hub.js";
import { createKeyboard } from "./keyboard.js";
import { createList } from "./list.js";
import { createLooks } from "./looks.js";
import {
  closed,
  modal,
  notify,
  output,
  problem,
  retract,
  toast,
} from "./messages.js";
import { createOutreach } from "./outreach.js";
import { createOverview } from "./overview.js";
import { createPalette } from "./palette.js";
import { createPhone } from "./phone.js";
import { createViews } from "./product.js";
import { createProfile } from "./profile.js";
import { createProgress } from "./progress.js";
import { createRates } from "./rates.js";
import { createReminders } from "./reminders.js";
import { createReport } from "./report.js";
import { createResearch } from "./research.js";
import { createResumes } from "./resumes.js";
import { createRuns } from "./runs.js";
import { createSchedules } from "./schedules.js";
import { createSent } from "./sent.js";
import { createSettings } from "./settings.js";
import {
  commit,
  drawn,
  go,
  notices,
  pages,
  render,
  settled,
  tick,
  undoable,
} from "./shell.js";
import {
  data,
  demo,
  drafts,
  page,
  prefs,
  queue,
  running,
  save,
  session,
  state,
} from "./state.js";
import { createStories } from "./stories.js";
import { createSubmitted } from "./submitted.js";
import { createSuggestions } from "./suggestions.js";
import { createTools } from "./tools.js";
import { createUpdates } from "./updates.js";
import { createUsage } from "./usage.js";
import version from "./vendor/version.js";
import { createVoice } from "./voice.js";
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
const looks = createLooks({ render });
const usage = createUsage({
  esc,
  icon,
  modal,
  save,
  prefs: () => state.prefs,
  config: () => state.config,
});
const sent = createSent({ esc, btn, ago, modal, data: () => data });
const product = createViews({
  sent,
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
  look: (url) => looks.status(url),
  how: (x) => rates.note(x),
});
const rates = createRates({
  esc,
  icon,
  btn,
  ago,
  heading,
  blank,
  modal,
  change: (...args) => change(...args),
  problem,
  close: () => dialog.close(),
  data: () => data,
});
const research = createResearch({
  esc,
  icon,
  btn,
  markdown: (text, links) => markdown(text, links),
});
const progress = createProgress({
  esc,
  main,
  say,
  markdown: (text) => markdown(text),
  running: (id) => running.has(id),
  current: () => session?.id,
});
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
  count: usage.count,
});
const assist = createAssist({
  changed: () => phone.changed(),
  // An application waits for the person, who may be anywhere.
  alert(text) {
    alertAway(text);
    phone.alert(text);
  },
  lock,
  problem,
  manual: (ids) => hub.manual(ids),
  speak: (name, short) => voice.bar(name, short),
  count: usage.count,
  local: () => state.prefs,
  esc,
  icon,
  btn,
  ago,
  modal,
  toast,
  notify,
  retract,
  save,
  render,
  close: closed,
  link: (v) => link("jobs", v),
  page: () => page,
  data: () => data,
  config: () => state.config,
  everyday: (id) => everyday(id),
  asked: (id) => asked(id),
});
// Opus is on every paid plan. A plan with a stronger model gets that one, unless
// someone chose another meanwhile.
function useClaude() {
  const first = { provider: "Claude Code", model: "claude-opus-5-6" };
  state.config = first;
  api.agents().then(
    (list) => {
      const [best] = list.find((a) => a.name === first.provider)?.models ?? [];
      if (!best || state.config !== first) return;
      state.config = { ...first, model: best.id };
      save();
      render();
    },
    () => {},
  );
}
const hub = createHub({
  count: usage.count,
  usage: usage.line,
  assist,
  open: (page) => go(page),
  useClaude,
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
  changed: () => phone.changed(),
  phoneButton: () => phone.button(),
  demo,
  prefs,
  close: closed,
  dismiss: (x) => dismissRole(x),
  everyday: (id) => everyday(id),
  link: (v) => link("jobs", v),
  page: () => page,
  data: () => data,
  config: () => state.config,
});
const phone = createPhone({
  esc,
  btn,
  ago,
  modal,
  dialog,
  problem,
  notify,
  render,
  save,
  prefs: () => state.prefs,
  hub: hub.phone,
  page: () => page,
});
document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset.job) hub.pick(el.dataset.job, el.checked);
});
const { nextStep, configure } = createAgent(usage);
const { drawSheets, paper, linkedinHelp, upload, keepFile, openLinkedin } =
  createDocuments({ product });
const details = createDetails({
  esc,
  btn,
  lock,
  modal,
  toast,
  dialog,
  save,
  render,
  count: usage.count,
  close: () => dialog.close(),
  data: () => data,
  config: () => state.config,
  answers: () => applying.manage(),
  again: () => assist.again(),
});
const { profileFields, unsavedProfile, profile, profileState } = createProfile({
  details,
  keepFile,
  linkedinHelp,
  nextStep,
  openLinkedin,
  paper,
  upload,
});
const { activityTabs, sessionAgent, sessionRow, sessions, historyPage } =
  createHistory({ product, progress });
const { tracker, typed, drawPane, show, closePane, tabs, rows, redraw } =
  createList({ activityTabs, product, sessions });
const { alertAway } = createReminders();
const { enqueue, generate, openSession } = createRuns({
  alertAway,
  configure,
  progress,
  redraw,
  usage,
});
createSuggestions({
  product,
  apply: (ids) => {
    go("Apply");
    assist.begin(ids);
  },
});
const voice = createVoice({
  markdown: (text) => markdown(text),
  late: assist.late,
  back: assist.back,
});
const stories = createStories({ configure, generate, voice });
const resumes = createResumes();
const schedules = createSchedules({ enqueue });
const { markdown, conversation, enhance } = createConversation({
  configure,
  generate,
  openSession,
  product,
  progress,
  research,
  sessionAgent,
  stories,
  voice,
});
const { start, write, tools, setup } = createTools({
  configure,
  generate,
  keepFile,
  linkedinHelp,
  paper,
  profileFields,
  sessionRow,
  unsavedProfile,
  upload,
  usage,
  voice,
});
const { overview, allDue } = createOverview({ product, rates, setup });
const { change, dismissRole } = createChanges({
  allDue,
  drawPane,
  rows,
  tabs,
  typed,
});
const { edit, keep } = createEditor({ rates, sessionRow, show, start, write });
const { everyday, asked } = createSubmitted({
  assist,
  applying,
  change,
  edit,
  keep,
  rates,
});
createOutreach({ change, edit, show, write });
const updates = createUpdates({
  esc,
  icon,
  btn,
  action,
  version,
  problem,
  say,
  save,
  render,
  page: () => page,
  prefs: () => state.prefs,
});
const report = createReport({
  esc,
  btn,
  version,
  modal,
  toast,
  notify,
  problem,
  close: () => dialog.close(),
  config: () => state.config,
});
createSettings({ phone, report, updates, voice });
const { palette, moveResult } = createPalette();
createKeyboard({ closePane, dismissRole, edit, moveResult, palette });
on(hub.actions);
on(phone.actions);
on(assist.actions);
on(details.actions);
on(sent.actions);
on(usage.actions);
on(rates.actions);
on({
  update: (k) => updates.act(k),
  report: (k) => report.act(k, session),
});
notices.push(() => (page === "Overview" ? updates.notice() : ""));
notices.push(() => {
  const n = page === "Overview" && assist.waiting().length;
  return n
    ? `<div class="notice">${n === 1 ? "1 application is" : n + " applications are"} waiting to be filled in.${btn("nav:Apply", "Open Apply")}</div>`
    : "";
});
Object.assign(pages, {
  Overview: overview,
  Apply: hub.page,
  Applications: tracker,
  Outreach: tracker,
  "AI tools": tools,
  History: () => (session ? conversation() : historyPage()),
  Profile: profile,
  "Response rates": rates.page,
  Stories: stories.page,
  Resumes: resumes.page,
  "Scheduled work": schedules.page,
});
drawn.push(profileState, enhance, tick);
settled.push(drawSheets, voice.follow);
render();
updates.start();
phone.start();
