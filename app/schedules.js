// Scheduled work: AI sessions that start at set times while the app is open.
// Results wait in History. Nothing is ever sent to anyone or submitted.
import { agents, day, prompt } from "./data.js";
import { lastContact, quiet } from "./records.js";
import { on } from "./actions.js";
import {
  $,
  action,
  ago,
  area,
  blank,
  btn,
  date,
  dialog,
  esc,
  field,
  heading,
  icon,
  uuid,
} from "./dom.js";
import { modal, problem, toast } from "./messages.js";
import { commit, render, undoable } from "./shell.js";
import { demo, page, queue, running, save, state } from "./state.js";
import { clock } from "./usage.js";

const week = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekdays = [1, 2, 3, 4, 5];
// Each message is one request on someone's plan.
const batch = 3;
const kinds = {
  roles: {
    name: "Find new roles",
    icon: "search",
    about: "Searches the web for openings that fit your target role.",
    sends:
      "Your target role and the preferences above are sent to your AI agent, which searches the web. Your resume and contacts are not.",
  },
  followups: {
    name: "Draft follow-ups",
    icon: "send",
    about:
      "Writes a message where a follow-up is due, or nobody answered for two weeks.",
    sends: `Up to ${batch} each time. Your target role, resume and that record's details and notes are sent to your AI agent. You copy and send each message yourself.`,
  },
};

// The time a schedule was last due, or is due next. Days are 0 for Sunday.
export function slot({ days, time }, now, step) {
  const [hours, minutes] = time.split(":").map(Number),
    from = new Date(now);
  for (let n = 0; n <= 7; n++) {
    const at = new Date(
      from.getFullYear(),
      from.getMonth(),
      from.getDate() + n * step,
      hours,
      minutes,
    );
    if (!days.includes(at.getDay())) continue;
    if (step < 0 ? at <= now : at > now) return at.getTime();
  }
  return 0;
}

export function createSchedules({ enqueue }) {
  const list = () => (state.prefs.schedules ??= []);
  const find = (id) => list().find((x) => x.id === id);
  const results = (x) => state.real.history.filter((s) => s.schedule === x.id);
  const pending = (x) =>
    results(x).some((s) => running.has(s.id) || queue.includes(s));

  const session = (x, index, title, text, job, more = {}) => ({
    ...{ index, id: uuid(), title: agents[index][0] + " · " + title },
    ...{ config: { ...state.config }, date: day() },
    error: "Interrupted. Retry to continue.",
    messages: prompt(index, text, job, state.real),
    ...(job ? { job: job.id } : {}),
    ...more,
    schedule: x.id,
  });
  // No reply for two weeks, or a follow-up that is due.
  const open = (x) =>
    quiet(x) ||
    (["Applied", "Sent"].includes(x.status) &&
      x.due &&
      x.due <= day() &&
      (!x.next || /follow/i.test(x.next)));
  // Those without a scheduled message from the last two weeks.
  function waiting() {
    const { jobs, people, history } = state.real;
    const fresh = history.filter(
      (s) => s.schedule && s.index === 3 && s.date > day(-14),
    );
    const person = people.filter(
      (p) => open(p) && !fresh.some((s) => s.person === p.id),
    );
    return [
      ...person.map((p) => [p, jobs.find((j) => j.id === p.job), p]),
      // A role with a contact is followed up through that contact.
      ...jobs
        .filter(
          (j) =>
            open(j) &&
            !people.some((p) => p.job === j.id) &&
            !fresh.some((s) => s.job === j.id),
        )
        .map((j) => [j, j]),
    ];
  }
  function work(x) {
    if (x.kind === "roles")
      return [session(x, 8, "scheduled", x.text, undefined)];
    return waiting()
      .slice(0, batch)
      .map(([record, job, person]) =>
        session(
          x,
          3,
          record.company,
          (person
            ? `${person.name} at ${person.company}\n`
            : `The recruiter for ${job.name} at ${job.company}\n`) +
            `This is a follow-up, not a first message. ${person ? "My last message was" : "I applied"} on ${date(lastContact({ ...record, log: record.log ?? [] }), { month: "long", day: "numeric", year: "numeric" })} and there has been no reply.` +
            (record.notes && person ? "\n\n" + record.notes : ""),
          job,
          person ? { person: person.id } : {},
        ),
      );
  }
  // Starts a schedule now. Returns what to say when there is nothing to do.
  function start(x) {
    if (!state.config.provider) return "Connect an AI agent first.";
    if (x.kind === "roles" && !state.real.target?.trim())
      return "Add your target role in Profile first.";
    if (pending(x)) return "The last one has not finished yet.";
    const sessions = work(x);
    if (!sessions.length) return "Nobody to follow up with right now.";
    state.real.history.unshift(...sessions);
    enqueue(sessions);
    return "";
  }
  function check() {
    const now = Date.now();
    let changed = false;
    for (const x of list()) {
      const due = slot(x, now, -1);
      if (x.paused || !due || due <= x.last) continue;
      // A time missed earlier today still counts. Older ones are skipped.
      const today = new Date(due).toDateString() === new Date().toDateString();
      x.last = now;
      x.note = today
        ? start(x)
        : `Skipped ${clock(due)}, because RayJobPrep was closed.`;
      changed = true;
    }
    if (!changed) return;
    save();
    if (page === "Scheduled work" && !dialog.open) render();
  }
  setTimeout(check, 3000);
  setInterval(check, 30000);

  const names = (days) =>
    days.length === 7
      ? "Every day"
      : String(days) === String(weekdays)
        ? "Weekdays"
        : days.map((n) => week[n]).join(", ");
  const hour = (time) =>
    new Date("2000-01-01T" + time).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
  function row(x) {
    const { name } = kinds[x.kind],
      [last] = results(x),
      next = slot(x, Date.now(), 1);
    return `<div class="suggestion job"><div><b>${name}</b><p>${esc(names(x.days) + " at " + hour(x.time))}${x.paused ? " · Paused" : " · Next " + esc(clock(next))}</p>${x.text ? `<p class="why">${esc(x.text)}</p>` : ""}${x.note ? `<small class="soon-note">${esc(x.note)}</small>` : ""}${last ? `<small>${pending(x) ? "In progress" : "Last ran " + ago(last.date).toLowerCase()}</small>` : ""}</div><div class="quick">${last ? btn("session:" + last.id, "Last result", "", "link") : ""}${btn("schedule-run:" + x.id, "Run now", "play")}${action("schedule-pause:" + x.id, (x.paused ? "Resume " : "Pause ") + name, x.paused ? "circle-play" : "pause")}${action("schedule-edit:" + x.id, "Edit " + name, "pencil")}${action("schedule-delete:" + x.id, "Delete " + name, "trash")}</div></div>`;
  }
  function view() {
    const top = (extra) =>
      heading(
        "Scheduled work",
        "Runs while RayJobPrep is open. Results wait for you in History, and nothing is sent or submitted.",
        extra,
        btn("nav:AI tools", "All tools", "arrow-left", "link"),
      );
    if (demo())
      return (
        top("") +
        "<p>This uses your own records. Exit the sample data to set it up.</p>"
      );
    const add = Object.entries(kinds)
      .map(
        ([kind, { name, icon: glyph, about }]) =>
          `<button type="button" class="item" data-do="schedule-add:${kind}">${icon(glyph)}<span><b>${name}</b><p>${about}</p></span>${icon("plus")}</button>`,
      )
      .join("");
    return (
      top("") +
      (list().length
        ? `<section class="review">${list().map(row).join("")}</section>`
        : blank(
            "calendar-clock",
            "Nothing scheduled yet",
            "Choose what should happen by itself. You can pause it at any time.",
          )) +
      `<section class="section"><h2>Add</h2>${add}</section>`
    );
  }
  function edit(kind, x) {
    const { name, sends } = kinds[kind],
      days = x?.days ?? weekdays;
    modal(
      name,
      `<fieldset class="days"><legend>Days</legend>${[1, 2, 3, 4, 5, 6, 0].map((n) => `<label class="check"><input type="checkbox" name="day${n}" ${days.includes(n) ? "checked" : ""}>${week[n]}</label>`).join("")}</fieldset>` +
        field("Time", "time", x?.time ?? "08:00", "time", "required") +
        (kind === "roles"
          ? area(
              "Location and preferences",
              "text",
              x?.text,
              "For example: remote in the US, $150k or more, no agencies",
            )
          : "") +
        `<p>${sends} ${kind === "roles" ? "Each time is one request on your plan." : "Each message is one request on your plan."}</p><p>If RayJobPrep is closed at that time, it runs when you open it later the same day.</p>`,
      (v) => {
        const chosen = week.map((_, n) => n).filter((n) => v["day" + n]);
        if (!chosen.length) return problem("Choose at least one day.");
        const next = { days: chosen, time: v.time, text: v.text?.trim() ?? "" };
        // Starts with the next time, not with one that has already passed.
        if (x) Object.assign(x, next, { last: Date.now(), note: "" });
        else
          list().push({
            ...{ id: uuid(), kind, ...next },
            ...{ paused: false, last: Date.now(), note: "" },
          });
        commit();
        toast(x ? "Schedule saved" : name + " is scheduled");
      },
      x ? "Save" : "Schedule",
    );
  }
  on({
    "schedule-add": (kind) => edit(kind),
    "schedule-edit": (id) => edit(find(id).kind, find(id)),
    "schedule-run"(id) {
      const x = find(id),
        note = start(x);
      if (note) return problem(note);
      x.note = "";
      save();
      render();
      toast(kinds[x.kind].name + " started. The result will be in History");
    },
    "schedule-pause"(id) {
      const x = find(id);
      x.paused = !x.paused;
      // Times that passed meanwhile do not count.
      x.last = Date.now();
      x.note = "";
      save();
      render();
      $(`[data-do="schedule-pause:${id}"]`).focus();
    },
    "schedule-delete"(id) {
      const before = [...list()];
      state.prefs.schedules = before.filter((x) => x.id !== id);
      save();
      render();
      toast(
        "Schedule deleted. Its results stay in History",
        undoable(() => (state.prefs.schedules = before)),
      );
    },
  });
  return { page: view };
}
