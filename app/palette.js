// Ctrl+K search over commands, records and sessions.
import { agents, retired } from "./data.js";
import { on } from "./actions.js";
import { $, ago, dialog, esc, icon, say, shortcut } from "./dom.js";
import { nav } from "./shell.js";
import { data, demo } from "./state.js";

export function createPalette() {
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
    ["story:new", "Add story", "plus"],
    ...nav.map(([name, i]) => ["nav:" + name, "Go to " + name, i]),
    ["nav:Resumes", "Go to Resume versions", "file-text"],
    ["nav:Scheduled work", "Go to Scheduled work", "calendar-clock"],
    ["nav:Response rates", "Go to Response rates", "chart-no-axes-column"],
    ...agents
      .map(([name, i], j) => ["agent:" + j, name, i, "AI tool"])
      .filter((_, j) => !retired.includes(j) && j !== 9),
    ["linkedin", "Open my LinkedIn", "external-link"],
    ["assist-setup", "My details for applications", "list-checks"],
    ["answers", "Saved answers", "list-checks"],
    ["config", "Choose AI agent", "cpu"],
    ["usage", "AI usage", "gauge"],
    ["backup", "Local data and backups", "database"],
    ["report", "Report a problem", "bug"],
    [
      "demo",
      demo() ? "Exit sample data" : "Open sample data",
      "panels-top-left",
    ],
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
  document.addEventListener("input", (e) => {
    if (e.target.id === "find") results(e.target.value);
  });
  on({
    palette() {
      palette();
    },
  });
  return { palette, moveResult };
}
