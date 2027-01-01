// Messages at the bottom of the window, and the dialog.
import { on } from "./actions.js";
import { $, action, btn, dialog, esc, land } from "./dom.js";

export const output = $("output");
let timer,
  buttons = [],
  waiting = [];
// Each action is a [label, function] pair. Messages with actions stay up longer.
export function toast(msg, actions = [], time = actions.length ? 10000 : 4200) {
  clearTimeout(timer);
  buttons = actions.map(([, run]) => run);
  output.innerHTML =
    `<span>${esc(msg)}</span>` +
    actions.map(([label], i) => btn(i ? "undo:" + i : "undo", label)).join("") +
    action("hide", "Dismiss message", "x");
  // An open dialog covers the page, so the message has to sit inside it.
  (dialog.open ? dialog : document.body).append(output);
  const start = () => (timer = setTimeout(hide, time));
  // Nobody should lose Undo while reaching for it.
  output.onpointerenter = output.onfocusin = () => clearTimeout(timer);
  output.onpointerleave = output.onfocusout = start;
  start();
}
export function hide() {
  clearTimeout(timer);
  buttons = [];
  output.innerHTML = "";
  // Anything queued waits until the current action has had its say.
  setTimeout(() => {
    if (waiting.length && !output.innerHTML) toast(...waiting.shift());
  });
}
// News that arrives on its own must not push out an Undo.
export const notify = (...message) =>
  buttons.length ? waiting.push(message) : toast(...message);
// Takes back news whose action has been used another way, so it does not stay
// up and hold back what comes next. Named by its action or its text.
export function retract(what) {
  waiting = waiting.filter(
    ([text, actions = []]) =>
      text !== what && actions.every(([, action]) => action !== what),
  );
  if (buttons.includes(what) || output.firstChild?.textContent === what) hide();
}
export const problem = (msg) => toast(msg, [], 9000);
// Closes the dialog and waits until everything that listens for it has run.
// An application started before that would be ended by the late event.
export const closed = () =>
  new Promise((done) => {
    if (!dialog.open) return done();
    dialog.addEventListener("close", () => done(), { once: true });
    dialog.close();
  });
// Messages belong to the workspace they came from.
export function forget() {
  waiting = [];
  hide();
}
export function modal(title, html, submit, label = "Save", extra = "") {
  const again = dialog.open;
  dialog.className = "";
  dialog.setAttribute("aria-label", title);
  dialog.innerHTML = `<form><div class="row"><h2>${esc(title)}</h2>${action("close", "Close", "x")}</div><div class="body" tabindex="-1">${html}</div>${submit ? `<footer>${extra || btn("close", "Cancel")}<button class="primary">${label}</button></footer>` : ""}</form>`;
  dialog.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    if (submit) await submit(Object.fromEntries(new FormData(e.target)));
  };
  dialog.showModal();
  if (again) $("dialog .body").focus();
}
on({
  hide() {
    hide();
    land();
  },
  undo(k) {
    const run = buttons[k || 0];
    hide();
    run();
    land();
  },
  close() {
    dialog.close();
  },
});
