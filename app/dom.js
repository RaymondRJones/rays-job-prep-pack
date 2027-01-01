// Helpers that build markup, and the few page elements that always exist.
import icons from "./vendor/icons.js";
import { day } from "./data.js";

export const $ = (s) => document.querySelector(s);
export const main = $("main"),
  dialog = $("dialog");
export const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;")
    .replaceAll(">", "&gt;");
export function icon(name, size = 16) {
  if (!icons[name]) console.error("Missing icon " + name);
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name] || ""}</svg>`;
}
export const btn = (action, label, i = "", style = "") =>
  `<button type="button" class="${style}" data-do="${esc(action)}">${i ? icon(i) : ""}${esc(label)}</button>`;
// Icon-only button. The label doubles as the tooltip.
export const action = (name, label, i) =>
  `<button type="button" class="act" data-do="${esc(name)}" aria-label="${esc(label)}" title="${esc(label)}">${icon(i)}</button>`;
export const options = (list, v) =>
  list
    .map(
      (item) => `<option ${item === v ? "selected" : ""}>${esc(item)}</option>`,
    )
    .join("");
export const field = (label, name, value = "", type = "text", attrs = "") =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
export const area = (label, name, value = "", hint = "") =>
  `<label>${label}<textarea name="${name}" placeholder="${esc(hint)}">${esc(value)}</textarea></label>`;
export const select = (label, name, list, v) =>
  `<label>${label}<select name="${name}">${options(list, v)}</select></label>`;
export const date = (d, opts = { month: "short", day: "numeric" }) =>
  d ? new Date(d + "T12:00").toLocaleDateString("en-US", opts) : "—";
export const ago = (d) =>
  d === day()
    ? "Today"
    : d === day(-1)
      ? "Yesterday"
      : date(
          d,
          d.slice(0, 4) === day().slice(0, 4)
            ? undefined
            : { month: "short", day: "numeric", year: "numeric" },
        );
export const uuid = () => crypto.randomUUID();
// For screen readers, when the change on screen has no message of its own.
export const say = (text) => ($("#announce").textContent = text);
export const shortcut = (k) =>
  (navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl ") + k;
export const heading = (title, sub, action = "", eyebrow = "") =>
  `<header><div>${eyebrow}<h1>${esc(title)}</h1><p>${esc(sub)}</p></div><div class="actions">${action}</div></header>`;
// The clicked control is often gone after a page change. Start from the new page.
export function land() {
  if (document.activeElement === document.body) main.focus();
}
// Job links often lack a scheme. Contact details may not be links at all.
export const link = (k, v) => {
  const text = String(v ?? "").trim();
  if (/^https?:\/\//i.test(text)) return text;
  return k === "jobs" && /^[\w-]+(\.[\w-]+)+([/?#:]|$)/.test(text)
    ? "https://" + text
    : "";
};
export const blank = (i, title, text, action = "") =>
  `<div class="empty">${icon(i, 28)}<b>${title}</b><p>${text}</p>${action}</div>`;
// Says that what is shown here is stored encrypted.
export const lock = (text = "Encrypted on this computer") =>
  `<span class="lock">${icon("lock", 13)}${esc(text)}</span>`;
export const late = (d) =>
  Math.round((Date.parse(day()) - Date.parse(d)) / 86400000);
export const dueLabel = (d) =>
  d < day()
    ? `<em class="late">${late(d)}d late</em>`
    : d === day()
      ? '<em class="soon">Today</em>'
      : `<em>${d === day(1) ? "Tomorrow" : ago(d)}</em>`;
export const words = (text) => text.split(/\s+/).filter(Boolean).length;
