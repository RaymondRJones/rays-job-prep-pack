// How much of each AI plan RayJobPrep has used. Counts stay on this computer.
import { agents, day } from "./data.js";

const keep = 90,
  shown = 30;
const short = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
export const tokens = ({ input, output }) =>
  short.format(input + output) + " tokens";
// "3:10 PM", with the date when that is not today.
export function clock(ms) {
  const at = new Date(ms);
  return at.toLocaleString("en-US", {
    ...(at.toDateString() === new Date().toDateString()
      ? {}
      : { month: "short", day: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
}
// An agent's own message, ready for another sentence after it.
export const sentence = (text) => text.trim().replace(/([^.!?])$/, "$1.");
export const add = (a, b) => ({
  calls: (a?.calls ?? 0) + 1,
  input: (a?.input ?? 0) + (b?.input ?? 0),
  output: (a?.output ?? 0) + (b?.output ?? 0),
  cost: (a?.cost ?? 0) + (b?.cost ?? 0),
});

export function createUsage(ui) {
  const { esc, modal, prefs, save } = ui;
  // Adds one request to today's total for a tool and an agent.
  function count(tool, provider, result) {
    // A request that never ran, or was stopped early, reports nothing.
    if (result?.error && !result.usage) return;
    const at = day(),
      list = (prefs().usage ?? []).filter((x) => x.at > day(-keep));
    const old = list.find(
      (x) => x.at === at && x.tool === tool && x.provider === provider,
    );
    const next = { at, tool, provider, ...add(old, result?.usage) };
    prefs().usage = [...list.filter((x) => x !== old), next];
    save();
  }
  function open() {
    const rows = new Map();
    for (const x of prefs().usage ?? []) {
      if (x.at <= day(-shown)) continue;
      const key = x.tool + "|" + x.provider,
        row = rows.get(key) ?? { ...x, calls: 0, input: 0, output: 0, cost: 0 };
      for (const k of ["calls", "input", "output", "cost"]) row[k] += x[k];
      rows.set(key, row);
    }
    const list = [...rows.values()].sort(
      (a, b) => b.input + b.output - a.input - a.output,
    );
    const cost = (x) => (x.cost ? "$" + x.cost.toFixed(2) : "—");
    modal(
      "AI usage, last 30 days",
      list.length
        ? `<div class="scroll"><table class="usage"><thead><tr><th>Tool</th><th>Agent</th><th>Requests</th><th>Tokens</th><th>API price</th></tr></thead><tbody>${list.map((x) => `<tr><td>${esc(x.tool)}</td><td>${esc(x.provider)}</td><td>${x.calls}</td><td>${x.input + x.output ? short.format(x.input + x.output) : "Not reported"}</td><td>${cost(x)}</td></tr>`).join("")}</tbody></table></div><p>Only what RayJobPrep used. Tokens include text read again from the agent's cache. The API price is Claude Code's own estimate. With a subscription you pay your plan's price instead, and the same use counts toward its limit.</p>`
        : "<p>Nothing yet. Each request you make with the AI tools is counted here.</p>",
    );
  }
  return { count, tool: (s) => agents[s.index][0], actions: { usage: open } };
}
