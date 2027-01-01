// Problem reports. GitHub issues are public, so nothing an error says is ever
// copied. Each error is matched to one of the fixed labels below instead.
const repo = "https://github.com/RaymondRJones/rays-job-prep-pack";
const agents = ["Claude Code", "Codex", "Gemini"];
const errors = [
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "URIError",
  "AggregateError",
  "AbortError",
  "DataCloneError",
  "InvalidStateError",
  "NotAllowedError",
  "NotFoundError",
  "NotReadableError",
  "QuotaExceededError",
];
const causes = [
  [/not installed/i, "AI agent not installed"],
  [/timed out|timeout/i, "AI agent timed out"],
  [/exceeded|too large/i, "AI agent text too large"],
  [/no answer/i, "AI agent gave no answer"],
];
export const agentError = (text) =>
  causes.find(([pattern]) => pattern.test(text))?.[1] ?? "AI agent error";
// The main process wraps its errors as "Error invoking remote method 'save'".
export function appError(error, steps = []) {
  const step = /^Error invoking remote method '(\w+)'/.exec(
    error?.message,
  )?.[1];
  const name = errors.includes(error?.name) ? error.name : "Unknown error";
  return name + (steps.includes(step) ? " in " + step : "");
}
// Windows 11 still calls itself version 10.
export function systemName(text) {
  const [, name, version] =
    /^(win32|darwin) (\d+(?:\.\d+){0,3})$/.exec(text) ?? [];
  if (!name) return "Unknown";
  if (name === "darwin") return "macOS " + version;
  const build = Number(version.split(".")[2]);
  return `Windows ${build >= 22000 ? 11 : version.split(".")[0]} (build ${build || "unknown"})`;
}
export const draft = ({ version, system, agent, type = "" }) => ({
  title: "Problem report" + (type && ": " + type),
  body: [
    "What happened:",
    "",
    "",
    "What I expected:",
    "",
    "",
    "- App version: " + version,
    "- Operating system: " + systemName(system),
    "- AI agent: " + (agents.includes(agent) ? agent : "None"),
    "- Error type: " + (type || "None"),
  ].join("\n"),
});
// Windows cannot open links over 2081 characters. Null means paste it instead.
export function issueLink(title, body) {
  const link = (values) =>
    repo + "/issues/new?" + new URLSearchParams(values).toString();
  const full = link({ title, body });
  return full.length <= 2000
    ? { url: full, whole: true }
    : { url: link({ title }), whole: false };
}

export function createReport(ui) {
  const { esc, btn } = ui;
  function open(type, agent = ui.config().provider) {
    const { title, body } = draft({
      version: ui.version,
      system: api.system,
      agent,
      type,
    });
    ui.modal(
      "Report a problem",
      `<div class="notice warn"><p><b>Reports are public.</b> Anyone can read them on GitHub. Leave out names, companies, resume text, messages and anything else private.</p></div>
 <label>Title<input name="title" value="${esc(title)}" maxlength="100" required></label>
 <label>Report<textarea name="body" class="report" required>${esc(body)}</textarea></label>
 <p>This is the whole report. Opening it sends this text to GitHub, where you can check it again. It becomes public when you submit it there, which needs a GitHub account.</p>
 <p class="private">Found a security problem? ${btn("report:security", "Report it privately", "", "link")}</p>`,
      send,
      "Open on GitHub",
    );
  }
  async function send({ title, body }) {
    const { url, whole } = issueLink(title, body);
    try {
      if (!whole) await navigator.clipboard.writeText(body);
    } catch {
      return ui.problem("That report is too long. Shorten it and try again.");
    }
    if ((await api.open(url, "default")) !== true)
      return ui.problem("Couldn’t open your browser.");
    ui.close();
    ui.toast(
      whole
        ? "Check the report on GitHub, then submit it there."
        : "The report was too long to fill in, so it was copied. Paste it on GitHub.",
      [],
      9000,
    );
  }
  let offered = -Infinity;
  function offer(error) {
    // The details stay on this computer, in the developer console.
    if (performance.now() - offered < 60000) return;
    offered = performance.now();
    const type = appError(error, Object.keys(api));
    ui.notify("Something went wrong in RayJobPrep.", [
      ["Report a problem", () => open(type)],
    ]);
  }
  // Errors without an object are browser notes, such as a skipped resize.
  window.addEventListener("error", (e) => e.error && offer(e.error));
  window.addEventListener("unhandledrejection", (e) => offer(e.reason));
  return {
    setting: (row) =>
      row(
        "Report a problem",
        "Opens a public report on GitHub in your browser. You see and edit the text first.",
        btn("report", "Report a problem", "bug"),
      ),
    async act(name, session) {
      if (name === "session")
        return open(agentError(session.error), session.config.provider);
      if (name !== "security") return open();
      if (
        (await api.open(repo + "/security/advisories/new", "default")) !== true
      )
        ui.problem("Couldn’t open your browser.");
    },
  };
}
