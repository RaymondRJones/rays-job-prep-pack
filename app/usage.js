// How much of each AI plan RayJobPrep has used, and how much is left. Counts
// stay on this computer.
import { agents, day } from "./data.js";

const keep = 90,
  shown = 30,
  low = 20;
const plans = { "Claude Code": "Claude", Codex: "Codex" };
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
  const { esc, icon, modal, prefs, save } = ui;
  // What each agent last said is left of its plan. Not saved, since it is soon
  // out of date.
  const plan = new Map();
  async function check(provider, age) {
    const old = plan.get(provider);
    if (!plans[provider] || old?.busy) return old?.busy;
    const passed = old?.list?.some((x) => x.resets && x.resets < Date.now());
    if (old && Date.now() - old.at < (passed ? 60000 : age)) return;
    const busy = api.planLeft(provider).catch(() => null);
    plan.set(provider, { ...old, busy });
    plan.set(provider, { at: Date.now(), list: await busy });
    draw();
  }
  // A model's own limit matters only when that model is chosen.
  const mine = (x) =>
    !x.model ||
    (ui.config().model ?? "").toLowerCase().includes(x.model.toLowerCase());
  const until = (x) => (x.resets ? " until " + clock(x.resets) : "");
  function remaining(provider) {
    const { list } = plan.get(provider) ?? {};
    if (list === undefined) return "checking…";
    if (!list) return "what is left is not reported";
    return list
      .filter(mine)
      .map(
        (x) =>
          `${x.left}% left ${x.week ? "this week" + (x.model ? " for " + esc(x.model) : "") : until(x).trim() || "for now"}`,
      )
      .join(", ");
  }
  function words(provider) {
    const today = (prefs().usage ?? []).filter((x) => x.at === day()),
      calls = today.reduce((n, x) => n + x.calls, 0),
      total = today.reduce((n, x) => n + x.input + x.output, 0);
    const used = calls
      ? `${calls} ${calls === 1 ? "request" : "requests"}, ${short.format(total)} tokens`
      : "nothing yet";
    const tight = plan
      .get(provider)
      ?.list?.some((x) => mine(x) && x.left <= low);
    return `${icon("gauge")}<span>Used here today: ${used}</span>${plans[provider] ? `<span class="${tight ? "low" : ""}">${plans[provider]} plan: ${remaining(provider)}${tight ? ". Running low" : ""}</span>` : ""}`;
  }
  // Redrawn in place, so an answer never clears something being typed.
  function draw() {
    const line = document.querySelector("#spend");
    if (line) line.innerHTML = words(line.dataset.provider);
    const left = document.querySelector("#left");
    if (left) left.innerHTML = table();
  }
  // One line for a page, for the agent that page uses.
  function line(provider = "") {
    setTimeout(() => check(provider, 300000));
    return `<button type="button" id="spend" class="spend" data-do="usage" data-provider="${esc(provider)}" title="Show all usage">${words(provider)}</button>`;
  }
  function table() {
    const rows = Object.keys(plans).flatMap((name) => {
      const { list } = plan.get(name) ?? {};
      if (!list)
        return `<tr><td>${name}</td><td colspan="3">${list === undefined ? "Checking…" : "Not reported. It may not be installed or signed in, or uses an API key."}</td></tr>`;
      return list.map(
        (x) =>
          `<tr><td>${name}</td><td>${x.week ? "Weekly" : "Session"}${x.model ? ", " + esc(x.model) : ""}</td><td class="${x.left <= low ? "low" : ""}">${x.left}%</td><td>${x.resets ? clock(x.resets) : "—"}</td></tr>`,
      );
    });
    return `<table class="usage"><thead><tr><th>Plan</th><th>Limit</th><th>Left</th><th>Resets</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
  }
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
    draw();
    // Asking starts the agent once more, so not after every request in a row.
    if (plan.has(provider)) check(provider, 300000);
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
      "AI usage",
      `<h3>Left in your plans</h3><div class="scroll" id="left">${table()}</div><p>As Claude Code and Codex report it, including what you used outside RayJobPrep.</p><h3>Used by RayJobPrep, last 30 days</h3>` +
        (list.length
          ? `<div class="scroll"><table class="usage"><thead><tr><th>Tool</th><th>Agent</th><th>Requests</th><th>Tokens</th><th>API price</th></tr></thead><tbody>${list.map((x) => `<tr><td>${esc(x.tool)}</td><td>${esc(x.provider)}</td><td>${x.calls}</td><td>${x.input + x.output ? short.format(x.input + x.output) : "Not reported"}</td><td>${cost(x)}</td></tr>`).join("")}</tbody></table></div><p>Only what RayJobPrep used. Tokens include text read again from the agent's cache. The API price is Claude Code's own estimate. With a subscription you pay your plan's price instead, and the same use counts toward its limit.</p>`
          : "<p>Nothing yet. Each request you make with the AI tools is counted here.</p>"),
    );
    for (const name of Object.keys(plans)) check(name, 30000);
  }
  return {
    count,
    line,
    tool: (s) => agents[s.index][0],
    actions: { usage: open },
  };
}
