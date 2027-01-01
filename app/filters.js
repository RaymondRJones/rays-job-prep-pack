// Which records a list shows and in what order. Nothing here touches the page.
import { day } from "./data.js";
import {
  active,
  applied,
  closed,
  duplicates,
  quiet,
  reached,
  steps,
  unsent,
} from "./records.js";
import {
  data,
  filter,
  page,
  picked,
  prefs,
  query,
  revision,
  set,
  shown,
  sort,
} from "./state.js";

export const lists = ["Applications", "Outreach"];
export const boardView = () =>
  lists.includes(page) && prefs().view[page] === "Board";
export function listFilter() {
  const kept = lists.includes(page) && prefs().filter[page];
  return kept && (views[kept] || statuses(key()).includes(kept)) ? kept : "";
}
// Due reads best oldest first. Leave any order the user picked alone.
export function listSort() {
  const kept = lists.includes(page) && prefs().sort[page];
  if (kept && columns(key()).some(([by]) => by === kept.by))
    return { by: kept.by, down: !!kept.down };
  return filter === "Due"
    ? { by: "due", down: false }
    : { by: "date", down: true };
}
// Comparing every record again for each row would be slow, so keep the result
// until something is saved.
let copies = {};
export function dupes() {
  if (copies.data !== data || copies.revision !== revision)
    copies = { data, revision, found: duplicates(data.jobs) };
  return copies.found;
}
export function reset() {
  picked.clear();
  set({ lastPick: null, limit: 200 });
}
export const key = () => (page === "Applications" ? "jobs" : "people");
export const statuses = (k) =>
  k === "jobs"
    ? [...steps, "Rejected", "Withdrawn", "Dismissed"]
    : ["Draft", "Sent", "Replied", "Meeting", "Closed"];
// Filters that are not a single status.
export const views = {
  Active: (x) => active.includes(x.status),
  Submitted: applied,
  Contacted: (x) => x.status !== "Draft",
  Due: (x) => x.due && x.due <= day() && !closed.includes(x.status),
  "No next step": (x) => active.includes(x.status) && !x.due,
  Quiet: quiet,
  "Draft to send": unsent,
  Duplicates: (x) => dupes().has(x.id),
  "Reached screening": (x) => reached(x, "Screening"),
  "Reached interview": (x) => reached(x, "Interview"),
  "Reached offer": (x) => reached(x, "Offer"),
};
export const matches = (x, name) =>
  !name || (views[name] ? views[name](x) : x.status === name);
export const shownRecord = () => data[key()].find((x) => x.id === shown);
export const columns = (k) => [
  ["name", k === "jobs" ? "Role" : "Contact"],
  ["company", "Company"],
  ["status", "Status"],
  ["date", "Date"],
  ["due", "Next step"],
];
function sorted(k, list) {
  const { by, down } = sort;
  const value = (x) =>
    by === "status"
      ? String(statuses(k).indexOf(x.status)).padStart(2, "0")
      : (x[by] || "").toLowerCase();
  return list.sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    // Records without a next step stay at the end either way.
    if (!x || !y) return !x - !y;
    return down ? y.localeCompare(x) : x.localeCompare(y);
  });
}
export function found() {
  const k = key(),
    only = boardView() && !views[filter] ? "" : filter,
    text = query.toLowerCase();
  return sorted(
    k,
    data[k].filter(
      (x) =>
        matches(x, only) &&
        [
          x.name,
          x.company,
          x.notes,
          x.next,
          x.location,
          x.pay,
          x.channel,
          x.draft,
        ]
          .join(" ")
          .toLowerCase()
          .includes(text),
    ),
  );
}
export const soon = {
  Tomorrow: () => day(1),
  "In 3 days": () => day(3),
  "In a week": () => day(7),
  "No date": () => "",
};
