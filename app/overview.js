// The Overview page, its chart and the list of next steps.
import { day } from "./data.js";
import { applied, closed } from "./records.js";
import { on } from "./actions.js";
import {
  action,
  blank,
  btn,
  date,
  dialog,
  dueLabel,
  esc,
  heading,
  icon,
  options,
} from "./dom.js";
import { modal } from "./messages.js";
import { go, render } from "./shell.js";
import { data, prefs, range, save, set, state } from "./state.js";

export function createOverview({ product, rates, setup }) {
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
 ${rates.entry()}
 <section class="section"><div class="row"><h2>Activity</h2><select aria-label="Activity period" id="period">${options(["Last 7 days", "Last 14 days", "Last 30 days"], "Last " + range + " days")}</select></div>
 <div class="legend"><i></i>Applications<i></i>Outreach</div>${chart(jobs, sent)}</section>`
    );
  }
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
  function allDue() {
    modal(
      "Next steps",
      `<div>${agenda(upcoming()) || "<p>Add a next step date to any record to see it here.</p>"}</div>`,
    );
    dialog.className = "due";
  }
  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.id === "period") {
      set({ range: parseInt(el.value.split(" ")[1]) });
      prefs().range = range;
      save();
      render();
    }
  });
  on({
    idle() {
      go("Applications");
      set({ filter: "No next step" });
      render();
    },
    stat(k) {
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
    },
    due() {
      allDue();
    },
  });
  return { overview, allDue };
}
