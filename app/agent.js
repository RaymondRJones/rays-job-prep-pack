// Choosing and testing the AI agent, and the first steps of setup.
import { on } from "./actions.js";
import { $, action, btn, dialog, esc, uuid } from "./dom.js";
import { modal, toast } from "./messages.js";
import { commit, go } from "./shell.js";
import {
  agentName,
  data,
  modelName,
  page,
  set,
  starting,
  state,
} from "./state.js";

export function createAgent({ count }) {
  function nextStep() {
    if (!starting()) return;
    if (!data.resume.trim()) return page === "Profile" || go("Profile");
    if (!state.config.provider) return configure();
    set({ agent: 8 });
    go("AI tools");
  }
  async function configure() {
    modal(
      "AI agent",
      '<div id="found"><span class="spin"></span>Looking for installed agents…</div>',
    );
    const list = await api.agents();
    if (!dialog.open || !$("#found")) return;
    const ready = (a) => a.installed && a.signedIn;
    const current =
      list.find((a) => a.name === state.config.provider) ||
      list.find(ready) ||
      list[0];
    modal(
      "AI agent",
      "<p>RayJobPrep runs the agent you already have on this computer, with your own account. Your resume, job notes and messages are sent to that provider when you start a session.</p>" +
        '<div class="providers">' +
        list
          .map(
            (a) =>
              `<div class="provider"><label><input type="radio" name="provider" value="${a.name}" ${a === current ? "checked" : ""}><span><b>${a.name}</b><p>${ready(a) ? "Configured" : a.installed ? "Not signed in. Run this in a terminal:" : "Not installed. Run this in a terminal:"}</p></span></label>${ready(a) ? "" : `<div class="command"><code>${esc(a.installed ? a.login : a.install)}</code>${action("command", "Copy " + a.name + " command", "copy")}</div>`}</div>`,
          )
          .join("") +
        '</div><div id="models"></div><div class="test">' +
        btn("testAgent", "Test connection", "plug-zap") +
        btn("config", "Check again", "refresh-cw") +
        '<p id="connection" role="status"></p></div><p>The test sends one short prompt with none of your data. It may count toward your usage.</p>',
      (v) => {
        if (!ready(list.find((a) => a.name === v.provider)))
          return toast("Set up " + v.provider + " first, then check again.");
        state.config = { provider: v.provider, model: v.model };
        commit();
        toast(agentName(state.config) + " selected");
        if (["Overview", "Profile"].includes(page)) nextStep();
      },
      "Use agent",
    );
    const showModels = () => {
      const a = list.find(
        (a) => a.name === $("dialog [name=provider]:checked").value,
      );
      $('[data-do="testAgent"]').disabled = !ready(a);
      $("#connection").textContent = "";
      const now = a.name === state.config.provider ? state.config.model : "";
      const models = a.models.map((m, i) => [
        m.id,
        m.name + (i ? "" : ", strongest on your plan"),
      ]);
      if (now && !models.some(([id]) => id === now))
        models.unshift([now, modelName(now)]);
      // Only when the agent cannot say which models it has.
      if (!models.length) models.push(["", "Chosen by " + a.name]);
      $("#models").innerHTML =
        `<label>Model<select name="model">${models.map(([id, name]) => `<option value="${esc(id)}" ${id === now ? "selected" : ""}>${esc(name)}</option>`).join("")}</select></label>`;
    };
    $(".providers").onchange = showModels;
    $("#models").onchange = () => ($("#connection").textContent = "");
    showModels();
  }
  async function testAgent(button) {
    const form = button.form;
    const status = $("#connection");
    const { provider, model } = Object.fromEntries(new FormData(form));
    const config = { provider, model };
    const id = uuid();
    const stop = () => api.cancel(id);
    dialog.addEventListener("close", stop, { once: true });
    const controls = [
      ...form.querySelectorAll('input,select,button:not([data-do="close"])'),
    ];
    controls.forEach((el) => (el.disabled = true));
    status.textContent = "Checking " + agentName(config) + "… Close to stop.";
    try {
      const answer = await api.model(config, id, [
        { role: "system", content: "This is a connectivity check." },
        { role: "user", content: "Reply with OK." },
      ]);
      count("Connection test", provider, answer);
      status.textContent = answer.error
        ? "Connection failed. " + answer.error.slice(0, 300)
        : agentName(config) + " responded successfully.";
    } catch {
      status.textContent = "Connection failed. Check your CLI and sign-in.";
    } finally {
      dialog.removeEventListener("close", stop);
      controls.forEach((el) => (el.disabled = false));
      if (button.isConnected && dialog.open) button.focus();
    }
  }
  on({
    config() {
      configure();
    },
    testAgent(k, id, button) {
      testAgent(button);
    },
    async command(k, id, button) {
      await navigator.clipboard.writeText(
        button.previousElementSibling.textContent,
      );
      toast("Command copied");
    },
  });
  return { nextStep, configure };
}
