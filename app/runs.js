// Sending sessions to the agent, one by one or as a queue, and opening them.
import { agents, day, prompt, webTools } from "./data.js";
import { on } from "./actions.js";
import { dialog, esc, land, main, say, uuid } from "./dom.js";
import { found } from "./filters.js";
import { modal, notify, problem, toast } from "./messages.js";
import { commit, go, render, sidebar } from "./shell.js";
import {
  agent,
  agentName,
  data,
  page,
  picked,
  queue,
  running,
  save,
  session,
  set,
  state,
  unseen,
} from "./state.js";

export function createRuns({ alertAway, configure, progress, redraw }) {
  // Start reading at the top of the newest answer.
  function showAnswer() {
    const answers = main.querySelectorAll("article");
    if (answers.length > 1) [...answers].at(-1).scrollIntoView();
    else main.scrollTop = 0;
  }
  async function generate(s, quiet) {
    if (running.has(s.id)) return;
    running.set(s.id, Date.now());
    s.error = "Interrupted. Retry to continue.";
    save();
    // Queued sessions must not disturb the page someone is working on.
    if (!quiet || session === s) {
      render();
      main.scrollTop = main.scrollHeight;
    } else refreshActivity();
    const answer = await api
      .model(s.config, s.id, s.messages, webTools.includes(s.index))
      .catch((e) => ({ error: e.message }));
    running.delete(s.id);
    const stay = progress.finish(s.id);
    s.error = answer.error || "";
    if (!s.error) s.messages.push({ role: "assistant", content: answer });
    save();
    const news = s.title + (s.error ? " needs attention" : " is ready");
    if (!quiet)
      alertAway(
        agents[s.index][0] + (s.error ? " needs attention" : " is ready"),
      );
    if (session === s) {
      render();
      if (!stay()) showAnswer();
      return say(news);
    }
    unseen.add(s.id);
    refreshActivity();
    if (quiet || !data.history.includes(s)) return;
    notify(news, [["Open", () => openSession(s)]]);
  }
  function refreshActivity() {
    sidebar();
    if (page === "History" && !session) redraw();
    if (page === "AI tools" && agent === null) render();
  }
  let draining = false,
    finished = [];
  async function drain() {
    if (draining) return;
    draining = true;
    while (queue.length) {
      const s = queue.shift();
      await generate(s, true);
      finished.push(s);
      // A limit or sign-in problem would fail every session after this one too.
      if (s.error && s.error !== "Stopped") {
        for (const next of queue)
          next.error = "Not started, because the session before it failed.";
        set({ queue: [] });
        save();
      }
    }
    draining = false;
    const ready = finished.filter((s) => !s.error).length,
      failed = finished.some((s) => s.error && s.error !== "Stopped");
    finished = [];
    refreshActivity();
    const news =
      ready +
      (ready === 1 ? " role match is ready" : " role matches are ready") +
      (failed ? ". The rest need attention" : "");
    if (!ready && !failed) return;
    notify(news, [
      [
        "Open",
        () => {
          if (dialog.open) dialog.close();
          go("History");
        },
      ],
    ]);
    alertAway(news);
  }
  // Compare several roles with the resume, one after another.
  function compareMany(list) {
    if (!state.config.provider) return configure();
    if (!data.resume.trim())
      return problem("Save your resume in Profile first.");
    const ready = list.filter((x) => x.notes?.trim()),
      batch = ready.slice(0, 25),
      skipped = list.length - ready.length;
    if (!batch.length)
      return problem("Add the job description to these roles first.");
    const store = data;
    modal(
      `Compare ${batch.length === 1 ? "1 role" : batch.length + " roles"} with your resume?`,
      `<p>Your target role, resume and each role's details and notes are sent to ${esc(agentName(state.config))}, one role at a time. This makes ${batch.length === 1 ? "1 request" : batch.length + " requests"} on your own plan.</p>` +
        (skipped
          ? `<p>${skipped === 1 ? "1 role has" : skipped + " roles have"} no job description and will be skipped.</p>`
          : "") +
        (ready.length > batch.length
          ? "<p>Only the first 25 are included. Run the others afterwards.</p>"
          : "") +
        "<p>You can keep working. Keep RayJobPrep open until they finish.</p>",
      () => {
        const added = batch.map((job) => ({
          index: 6,
          id: uuid(),
          title: agents[6][0] + " · " + job.company,
          config: { ...state.config },
          date: day(),
          error: "Interrupted. Retry to continue.",
          messages: prompt(6, "", job, store),
          job: job.id,
        }));
        store.history.unshift(...added);
        queue.push(...added);
        picked.clear();
        commit();
        toast(
          added.length === 1
            ? "Comparing 1 role"
            : "Comparing " + added.length + " roles",
        );
        drain();
      },
      "Compare",
    );
  }
  function openSession(s) {
    if (dialog.open) dialog.close();
    unseen.delete(s.id);
    set({ session: s, reviewing: "open", page: "History" });
    render();
    showAnswer();
    land();
  }
  on({
    compareAll() {
      compareMany(found().filter((x) => picked.has(x.id)));
    },
    stop(k) {
      const s = k ? data.history.find((s) => s.id === k) : session;
      if (queue.includes(s)) {
        set({ queue: queue.filter((x) => x !== s) });
        s.error = "Stopped";
        save();
        render();
      } else api.cancel(s.id);
    },
    session(k) {
      openSession(data.history.find((s) => s.id === k));
    },
  });
  return { generate, openSession };
}
