// Clicks and forms. A button names its action in data-do="op:k:id", and a
// form is known by its id. Every feature registers its own here.
import { dialog } from "./dom.js";

// What each data-do="op:k:id" does. Every feature adds its own.
const actions = {};
export function on(more) {
  for (const op of Object.keys(more))
    if (actions[op]) throw Error("Two actions are named " + op);
  Object.assign(actions, more);
}
document.addEventListener("click", (e) => {
  const button = e.target.closest("[data-do]");
  if (!button) return;
  // The list moves up after the first click, so a double click would hit the next row.
  if (e.detail > 1 && button.closest(".task")) return;
  const [op, k, id] = button.dataset.do.split(":");
  if (button.role === "option") dialog.close();
  actions[op]?.(k, id, button);
});
// What each form does when it is sent, by the form's id.
const forms = {};
export const onSubmit = (more) => Object.assign(forms, more);
document.addEventListener("submit", (e) => {
  e.preventDefault();
  forms[e.target.id]?.(Object.fromEntries(new FormData(e.target)), e.target);
});
