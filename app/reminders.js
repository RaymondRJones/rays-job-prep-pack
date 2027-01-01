// Desktop notifications, and moving on to a new day.
import { day } from "./data.js";
import { closed } from "./records.js";
import { dialog } from "./dom.js";
import { render } from "./shell.js";
import { save, state } from "./state.js";

export function createReminders() {
  // Desktop notifications never name people or companies, since others may see
  // the screen.
  const alertAway = (text) =>
    state.prefs.reminders !== false && !document.hasFocus() && api.notify(text);
  let today = day();
  async function everyMinute() {
    // Left open overnight, "Today" has to move on. Wait for a quiet moment.
    if (
      today !== day() &&
      !dialog.open &&
      !document.activeElement.matches("input, textarea, select")
    ) {
      today = day();
      render();
    }
    if (new Date().getHours() < 9 || state.prefs.reminded === day()) return;
    const due = [...state.real.jobs, ...state.real.people].filter(
      (x) => x.due && x.due <= day() && !closed.includes(x.status),
    ).length;
    if (
      due &&
      (await alertAway(
        due + (due === 1 ? " next step is due" : " next steps are due"),
      ))
    ) {
      state.prefs.reminded = day();
      save();
    }
  }
  setInterval(everyMinute, 60000);
  return { alertAway };
}
