// The Local data dialog: backups, restoring, notifications, update checks and
// problem reports.
import { on } from "./actions.js";
import { validateBackup } from "./backup.js";
import { btn, dialog, icon } from "./dom.js";
import { forget, modal, problem, toast } from "./messages.js";
import { go } from "./shell.js";
import {
  canUndoRestore,
  demo,
  queue,
  replaceWorkspace,
  running,
  save,
  state,
} from "./state.js";

export function createSettings({ phone, report, updates, voice }) {
  function backup() {
    const row = (title, text, control) =>
      `<section class="setting"><div><h3>${title}</h3><p>${text}</p></div>${control}</section>`;
    modal(
      "Local data",
      "<p>Your workspace is encrypted and stays on this computer.</p>" +
        row(
          "Back up",
          "Includes drafts and history, not sample data. Opens only with this account on this computer.",
          btn("export", "Export encrypted backup", "download"),
        ) +
        row(
          "Move to another computer",
          "A readable file. Anyone who has it can see your personal information.",
          btn("export:portable", "Export unencrypted JSON", "download"),
        ) +
        row(
          "Restore a trusted backup",
          "Replaces your records after you confirm.",
          `<label class="file">${icon("upload")}Choose backup<input id="restore" type="file" accept=".json,.rjp"></label>`,
        ) +
        (canUndoRestore
          ? row(
              "Undo last restore",
              "Goes back to the copy saved just before it.",
              btn("undoRestore", "Undo restore", "rotate-ccw"),
            )
          : "") +
        row(
          "Desktop notifications",
          "While RayJobPrep is open behind other windows: due next steps once a day, and finished AI sessions. Names are never shown.",
          `<label class="check"><input type="checkbox" id="reminders" ${state.prefs.reminders === false ? "" : "checked"}>On</label>`,
        ) +
        phone.setting(row) +
        voice.setting(row) +
        updates.setting(row) +
        report.setting(row) +
        (demo()
          ? ""
          : row(
              "Sample data",
              "Try things out without touching your own records.",
              btn("demo", "Open sample data", "panels-top-left"),
            )),
    );
  }
  function confirmRestore(v) {
    validateBackup(v);
    if (running.size || queue.length)
      return problem("Finish or cancel the sessions in History first.");
    modal(
      "Replace personal workspace?",
      "<p>This replaces your records, profile, drafts and history. RayJobPrep will save one encrypted undo copy on this computer. Your current agent stays selected. You will be asked before sharing any restored chat.</p>",
      async () => {
        const form = dialog.querySelector("form");
        form.inert = true;
        const preventClose = (e) => e.preventDefault();
        dialog.addEventListener("cancel", preventClose);
        try {
          for (const s of v.real.history) s.restored = true;
          await replaceWorkspace(v.real);
          dialog.close();
          forget();
          go("Overview");
          toast("Workspace restored. Undo is available in Local data.");
        } catch {
          save();
          problem("Restore failed. Check available storage.");
        } finally {
          form.inert = false;
          dialog.removeEventListener("cancel", preventClose);
        }
      },
      "Replace data",
    );
  }
  document.addEventListener("change", async (e) => {
    const el = e.target;
    if (el.id === "reminders") {
      state.prefs.reminders = el.checked;
      save();
    }
    if (el.id === "restore" && el.files.length) {
      try {
        const file = el.files[0];
        if (file.size > 64 * 1024 * 1024)
          return problem("Backup exceeds 64 MiB.");
        const v = await api.restore(new Uint8Array(await file.arrayBuffer()));
        if (el.isConnected && dialog.open) confirmRestore(v);
      } catch {
        problem(
          "Invalid RayJobPrep backup. Encrypted files only open with the original account and computer.",
        );
      }
    }
  });
  on({
    backup() {
      backup();
    },
    async undoRestore(k, id, button) {
      try {
        const original = await api.beforeRestore();
        if (dialog.open && button.isConnected) confirmRestore(original);
      } catch {
        problem("Unable to open the previous workspace.");
      }
    },
    async export(k) {
      try {
        if (
          await api.export(
            { real: state.real, config: state.config },
            k === "portable",
          )
        )
          toast("Backup exported");
      } catch {
        problem(
          "Export failed. Choose a different location and keep the backup under 64 MiB.",
        );
      }
    },
  });
}
