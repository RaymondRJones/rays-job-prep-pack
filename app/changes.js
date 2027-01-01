// Changing, dismissing and deleting records. Every change can be undone.
import { day } from "./data.js";
import { logged, sends, update } from "./records.js";
import { on, onSubmit } from "./actions.js";
import { $, date, dialog, esc, land } from "./dom.js";
import { found, key, soon } from "./filters.js";
import { modal, toast } from "./messages.js";
import { commit, render, undoable } from "./shell.js";
import {
  data,
  drafts,
  dropDrafts,
  filter,
  page,
  picked,
  save,
  set,
  shown,
} from "./state.js";

export function createChanges({ allDue, drawPane, rows, tabs, typed }) {
  // Change records and offer to put back exactly the fields that changed.
  function change(list, edits, message, more = []) {
    const store = drafts(),
      unsaved = {};
    const before = list.map((x) => {
      const old = { ...x },
        next = edits(x);
      const at = `record:${data.jobs.includes(x) ? "jobs" : "people"}:${x.id}:`;
      // An older unsaved edit of the same field would undo this change later.
      for (const name of [
        ...Object.keys(next),
        ...(next.status ? ["date"] : []),
      ]) {
        if (store[at + name] === undefined) continue;
        unsaved[at + name] = store[at + name];
        delete store[at + name];
      }
      update(x, next);
      const changed = Object.keys(x).filter((name) => x[name] !== old[name]);
      return () => {
        for (const name of changed)
          if (name in old) x[name] = old[name];
          else delete x[name];
      };
    });
    const show = () => {
      const top = $("#pane")?.scrollTop;
      save();
      render();
      if ($("#pane")) $("#pane").scrollTop = top;
      if (dialog.open && dialog.className === "due") allDue();
    };
    show();
    toast(message, [
      [
        "Undo",
        () => {
          for (const back of before) back();
          Object.assign(store, unsaved);
          show();
        },
      ],
      ...more,
    ]);
  }
  const followUp = (list) => [
    "Follow up in a week",
    () =>
      change(
        list,
        (x) => ({ due: day(7), next: x.next || "Follow up" }),
        "Follow-up set for " + date(day(7)),
      ),
  ];
  const many = (list) =>
    list.length === 1 ? list[0].company : list.length + " records";
  function remove(k, list) {
    const ids = new Set(list);
    const store = data,
      kept = { ...drafts() },
      gone = [];
    store[k] = store[k].filter((x, i) => !ids.has(x.id) || !gone.push([i, x]));
    // Contacts stay, without a link to a role that is gone.
    const links = (k === "jobs" ? store.people : [])
      .filter((x) => ids.has(x.job))
      .map((x) => [x, x.job]);
    for (const [x] of links) x.job = "";
    for (const id of ids) {
      dropDrafts(`record:${k}:${id}:`);
      dropDrafts(`story:${id}:`);
      delete drafts()["reply:" + id];
    }
    const lost = Object.keys(kept).filter((name) => !(name in drafts()));
    if (k === "history") {
      set({ session: null, page: "History" });
    }
    picked.clear();
    commit();
    toast(
      gone.length === 1 ? "Deleted" : gone.length + " records deleted",
      [
        [
          "Undo",
          () => {
            for (const [i, x] of gone) store[k].splice(i, 0, x);
            for (const [x, job] of links) x.job ||= job;
            for (const name of lost) (store.drafts ??= {})[name] = kept[name];
            save();
            render();
          },
        ],
      ],
      20000,
    );
  }
  function nameOf(k, id) {
    const x = data[k].find((x) => x.id === id);
    return x.title ?? x.name + " at " + x.company;
  }
  function confirmRemove(k, ids) {
    const noun = {
      jobs: "application",
      people: "contact",
      history: "session",
      stories: "story",
    }[k];
    modal(
      ids.length === 1
        ? "Delete this " + noun + "?"
        : `Delete ${ids.length} ${noun}s?`,
      `<p>${ids.length === 1 ? `<b>${esc(nameOf(k, ids[0]))}</b><br>` : ""}${k === "history" ? "The whole conversation is removed." : k === "stories" ? "Its scores stay in History." : "Notes and next steps are removed too. AI sessions about it stay in History."} You can undo this for 20 seconds.</p>`,
      () => remove(k, ids),
      "Delete",
    );
    const button = dialog.querySelector("footer .primary");
    button.classList.add("remove");
    button.focus();
  }
  function setStatus(list, status) {
    const dated = list.some((x) => sends(x.status, status));
    change(
      list,
      (x) => ({ status, ...(sends(x.status, status) ? { date: day() } : {}) }),
      many(list) + " moved to " + status + (dated ? ", dated today" : ""),
      dated && list.every((x) => !x.due) ? [followUp(list)] : [],
    );
  }
  function dismissRole(x) {
    const inList = page === "Applications",
      ids = inList ? found().map((x) => x.id) : [],
      at = ids.indexOf(x.id);
    setStatus([x], "Dismissed");
    if (at < 0) return;
    // Carry on down the list when this role drops out of it.
    const next = filter === "Saved" ? (ids[at + 1] ?? ids[at - 1]) : x.id;
    if (shown) {
      set({ shown: next ?? "" });
      drawPane();
    }
    $(`#rows [data-do="show:jobs:${next}"]`)?.focus();
  }
  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.dataset.status) {
      const [k, id] = el.dataset.status.split(":");
      setStatus([data[k].find((x) => x.id === id)], el.value);
    }
    if (el.dataset.next) {
      const [k, id] = el.dataset.at.split(":"),
        x = data[k].find((x) => x.id === id),
        name = el.dataset.next,
        before = x[name];
      x[name] = el.value;
      save();
      // Focus is moving through the pane, so only redraw the list.
      $(".tabs").innerHTML = tabs();
      $("#rows").innerHTML = rows();
      delete drafts()[`record:${k}:${id}:${name}`];
      toast(
        "Next step saved",
        undoable(() => (x[name] = before)),
      );
    }
    if (el.dataset.bulk && el.value) {
      const list = data[key()].filter((x) => picked.has(x.id));
      picked.clear();
      if (el.dataset.bulk === "status") setStatus(list, el.value);
      else
        change(
          list,
          () => ({ due: soon[el.value]() }),
          "Next step for " + many(list) + ": " + el.value.toLowerCase(),
        );
      land();
    }
  });
  // Cards can be dragged to another column. Their status menu does the same.
  let dragged;
  document.addEventListener("dragstart", (e) => {
    dragged = e.target.closest?.("[data-drag]")?.dataset.drag;
  });
  document.addEventListener("dragend", () => {
    dragged = null;
    $(".column.over")?.classList.remove("over");
  });
  document.addEventListener("dragover", (e) => {
    const column = dragged && e.target.closest("[data-drop]");
    $(".column.over")?.classList.remove("over");
    if (!column) return;
    e.preventDefault();
    column.classList.add("over");
  });
  document.addEventListener("drop", (e) => {
    const column = dragged && e.target.closest("[data-drop]");
    if (!column) return;
    e.preventDefault();
    const [k, id] = dragged.split(":"),
      x = data[k].find((x) => x.id === id);
    dragged = null;
    if (x.status !== column.dataset.drop) setStatus([x], column.dataset.drop);
    else column.classList.remove("over");
  });
  onSubmit({
    log(v, form) {
      if (!v.note.trim()) return;
      const [k, id] = form.dataset.at.split(":");
      typed.delete(id);
      change(
        [data[k].find((x) => x.id === id)],
        (x) => logged(x, { at: day(), note: v.note.trim() }),
        "Added to the " + (k === "jobs" ? "timeline" : "contact history"),
      );
      $("#log input").focus();
    },
  });
  on({
    "dismiss-role"(k) {
      if (dialog.open) dialog.close();
      dismissRole(data.jobs.find((x) => x.id === k));
    },
    removeAll() {
      confirmRemove(key(), [...picked]);
    },
    delete(k, id) {
      confirmRemove(k, [id]);
    },
    done(k, id) {
      const x = data[k].find((x) => x.id === id);
      change(
        [x],
        () => ({
          due: "",
          next: "",
          ...logged(x, { at: day(), done: x.next || "Follow up" }),
        }),
        "Done: " + (x.next || x.company),
        [followUp([x])],
      );
    },
    snooze(k, id) {
      change(
        [data[k].find((x) => x.id === id)],
        () => ({ due: day(1) }),
        "Moved to tomorrow",
      );
    },
  });
  return { change, dismissRole };
}
