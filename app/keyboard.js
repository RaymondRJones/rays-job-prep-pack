// Keyboard shortcuts.
import { $, dialog, main } from "./dom.js";
import { key } from "./filters.js";
import { data, page, query, shown } from "./state.js";

export function createKeyboard({
  closePane,
  dismissRole,
  edit,
  moveResult,
  palette,
}) {
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (!dialog.open) palette();
      else if (dialog.className === "palette") dialog.close();
    }
    if (e.target.id === "search" && e.key === "Escape" && query) {
      e.target.value = "";
      e.target.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const keys =
      !dialog.open &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.target.matches("input:not(.pick), textarea, select");
    const step = { ArrowDown: 1, ArrowUp: -1, ...(keys && { j: 1, k: -1 }) }[
      e.key
    ];
    if (
      e.key === "Escape" &&
      !dialog.open &&
      shown &&
      $("#pane") &&
      e.target.id !== "search"
    )
      closePane();
    // E edits and X dismisses the row with focus, or the open record.
    if (keys && e.target.closest("#browse") && ["e", "x"].includes(e.key)) {
      const row = e.target.closest('#rows [data-do^="show:"]');
      const id = row ? row.dataset.do.split(":")[2] : shown;
      const x = data[key()].find((x) => x.id === id);
      if (x && e.key === "e") {
        e.preventDefault();
        edit(key(), id);
      }
      if (x?.status === "Saved" && e.key === "x") dismissRole(x);
    }
    if (e.key === "Enter" && e.target.matches("span[role=button]"))
      e.target.click();
    if (
      /^[jk]$/.test(e.key) &&
      keys &&
      [main, document.body].includes(e.target)
    )
      return $("#rows")?.querySelector(".record, .remind, .item")?.focus();
    // Most keys would otherwise pick and save a value without opening the menu.
    if (
      e.target.matches(".status, [data-bulk], #period") &&
      !e.ctrlKey &&
      !e.metaKey &&
      !/^(Tab|Shift|Escape|Enter| |F\d+)$/.test(e.key)
    ) {
      e.preventDefault();
      if (step) e.target.showPicker();
    }
    const row = e.target.closest("main .line, main .item, #search");
    if (step && row && !e.target.matches("select")) {
      // The pane has rows of its own, which are not part of the list.
      const area = e.target.closest("#pane") || $("#browse #rows") || main;
      const list = [...area.querySelectorAll(".record, .remind, .item")];
      const at = list.findIndex((el) => el === row || row.contains(el));
      const next = list[at + step];
      if (next) next.focus();
      else if (at === 0) $("#search")?.focus();
      e.preventDefault();
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !dialog.open) {
      if (e.key.toLowerCase() === "f" && $("#search")) {
        e.preventDefault();
        $("#search").select();
      }
      if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        edit(page === "Outreach" ? "people" : "jobs");
      }
    }
    if (e.target.id === "find") {
      if (step) moveResult(step);
      if (e.key === "Enter") $("#results [aria-selected=true]")?.click();
      if (step || e.key === "Enter") e.preventDefault();
    }
    if (
      e.key === "Enter" &&
      (e.ctrlKey || e.metaKey) &&
      e.target.matches("textarea")
    )
      e.target.form.requestSubmit();
  });
}
