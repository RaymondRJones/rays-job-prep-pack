// The History page and the session rows other pages show.
import { agents } from "./data.js";
import { openSuggestions, shared } from "./records.js";
import {
  action,
  ago,
  blank,
  btn,
  date,
  esc,
  heading,
  icon,
  late,
} from "./dom.js";
import { searchBox } from "./shell.js";
import {
  agentName,
  data,
  filter,
  paused,
  query,
  queue,
  running,
  unseen,
} from "./state.js";

export function createHistory({ product, progress }) {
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
  // Sample sessions have no agent behind them.
  const sessionAgent = (s) =>
    s.config.provider ? agentName(s.config) : "Example";
  // The start of the newest answer says more than the tool and agent names.
  function gist(s) {
    const { role, target } = shared(s);
    if (running.has(s.id))
      return progress.line(s.id) || "Waiting for " + s.config.provider;
    // The one that is running comes before the whole queue.
    const ahead = queue.indexOf(s) + 1;
    if (ahead && paused) return "Waits until you continue";
    if (ahead)
      return `Starts after ${ahead === 1 ? "1 session finishes" : ahead + " sessions finish"}`;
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
        ? [paused ? "Paused" : "Queued", ""]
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
        ? `<div class="tabs" role="group" aria-label="Filter">${activityTabs()}</div>`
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
  return { activityTabs, sessionAgent, sessionRow, sessions, historyPage };
}
