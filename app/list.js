// The Applications and Outreach lists, their board and the details pane.
import { active, applied, closed } from "./records.js";
import { on } from "./actions.js";
import {
  $,
  action,
  ago,
  blank,
  btn,
  dueLabel,
  esc,
  heading,
  icon,
  land,
  link,
  main,
  options,
  say,
} from "./dom.js";
import {
  boardView,
  columns,
  dupes,
  found,
  key,
  lists,
  listSort,
  matches,
  reset,
  shownRecord,
  soon,
  statuses,
  views,
} from "./filters.js";
import { go, hold, render, searchBox } from "./shell.js";
import {
  data,
  drafts,
  filter,
  keepPref,
  lastPick,
  limit,
  page,
  picked,
  saveSoon,
  set,
  shown,
  sort,
} from "./state.js";

export function createList({ activityTabs, product, sessions }) {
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
  function tabs() {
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
        ? btn(
            "more",
            `Show more (${list.length - limit} left)`,
            "",
            "link more",
          )
        : "")
    );
  }
  const bulkMenu = (name, label, list) =>
    `<select data-bulk="${name}" aria-label="${label}"><option value="">${label}</option>${options(list)}</select>`;
  // Redraw the list without losing the keyboard position.
  function redraw() {
    const restore = hold($("#rows").parentElement);
    const history = page === "History";
    if ($(".tabs")) $(".tabs").innerHTML = history ? activityTabs() : tabs();
    $("#rows").innerHTML = history ? sessions() : rows();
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
  document.addEventListener("input", (e) => {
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
  document.addEventListener("click", (e) => {
    if (e.target.dataset.pick) pick(e.target.dataset.pick, e.shiftKey);
  });
  on({
    show(k, id) {
      show(k, id);
    },
    "close-pane"() {
      closePane();
    },
    view(k) {
      picked.clear();
      keepPref("view", k);
      render();
      $(`[data-do="view:${k}"]`).focus();
    },
    filter(k) {
      set({ filter: k });
      if (lists.includes(page)) {
        keepPref("filter", k);
        set({ sort: listSort() });
      }
      reset();
      redraw();
    },
    sort(k) {
      set({ sort: { by: k, down: sort.by === k ? !sort.down : k === "date" } });
      keepPref("sort", sort);
      redraw();
    },
    more() {
      set({ limit: limit + 500 });
      redraw();
    },
    unpick() {
      picked.clear();
      redraw();
      land();
    },
    clear() {
      set({ query: "", filter: "" });
      if (lists.includes(page)) keepPref("filter", "");
      render();
      $("#search").focus();
    },
  });
  return { tracker, typed, drawPane, show, closePane, tabs, rows, redraw };
}
