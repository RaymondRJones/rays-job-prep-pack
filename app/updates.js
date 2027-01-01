// The notice about a newer version and its setting. updates.cjs asks GitHub.
const daily = 24 * 60 * 60 * 1000;
const page =
  "https://github.com/RaymondRJones/rays-job-prep-pack/releases/tag/v";
// Built here from a plain version number, never taken from GitHub's answer.
export const releaseLink = (version) =>
  typeof version === "string" && /^\d+\.\d+\.\d+(-[\w.-]+)?$/.test(version)
    ? page + version
    : "";

export function createUpdates(ui) {
  const { esc, icon, btn, action, version } = ui;
  // Kept on this computer with the other view settings, never in a backup.
  const kept = () => (ui.prefs().updates ??= {});
  // A version found before an upgrade says nothing about the one now running.
  const found = () => {
    const { off, found, from } = kept();
    return !off && from === version && releaseLink(found) ? found : "";
  };
  const due = () => {
    const { off, checked } = kept();
    // A clock that was set back must not stop the checks.
    return !off && !(Math.abs(Date.now() - checked) < daily);
  };
  async function check() {
    if (!due() || !(await api.updateReady())) return;
    // Saved first, so closing the app early cannot lead to a second request.
    kept().checked = Date.now();
    if (!(await ui.save())) return;
    const answer = await api.updateCheck();
    if (answer === null || kept().off) return;
    Object.assign(kept(), { found: answer, from: version });
    ui.save();
    const busy =
      document.querySelector("dialog").open ||
      document.activeElement.matches("input, textarea, select");
    if (!notice() || busy) return;
    ui.render();
    if (ui.page() === "Overview")
      ui.say("RayJobPrep " + answer + " is available.");
  }
  const quietly = () => check().catch((e) => console.warn(e));
  function notice() {
    const next = found();
    if (!next || next === kept().dismissed) return "";
    return `<div class="notice update">${icon("circle-arrow-up")}<p><b>RayJobPrep ${esc(next)} is available.</b> ${btn("backup", "Export a backup", "", "link")} before you install it.</p><div class="row">${btn("update:notes", "What’s new")}${btn("update:download", "Download")}${action("update:dismiss", "Dismiss this version", "x")}</div></div>`;
  }
  function setting(row) {
    const next = found();
    return row(
      "Check for new versions",
      `Once a day while RayJobPrep is open, it asks GitHub for the list of releases. Nothing about you or your records is sent. GitHub sees your IP address, as with any website. Nothing is installed for you.${next ? ` <b>Version ${esc(next)} is available.</b> ${btn("update:download", "Open its page", "", "link")}` : ""}`,
      `<label class="check"><input type="checkbox" id="updates" ${kept().off ? "" : "checked"}>On</label>`,
    );
  }
  async function act(name) {
    if (name === "dismiss") {
      kept().dismissed = found();
      ui.save();
      return ui.render();
    }
    if ((await api.open(releaseLink(found()), "default")) !== true)
      ui.problem("Couldn’t open your browser.");
  }
  document.addEventListener("change", async (e) => {
    if (e.target.id !== "updates") return;
    kept().off = !e.target.checked;
    await ui.save();
    ui.render();
    quietly();
  });
  return {
    notice,
    setting,
    act,
    start() {
      quietly();
      setInterval(quietly, 60 * 60 * 1000);
    },
  };
}
