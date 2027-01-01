// Sending sessions to the agent, one by one or as a queue, and opening them.
import { agents, day, prompt, webTools } from "./data.js";
import { on } from "./actions.js";
import { btn, dialog, esc, land, main, say, uuid } from "./dom.js";
import { found } from "./filters.js";
import { modal, notify, problem, toast } from "./messages.js";
import { commit, go, notices, render, sidebar } from "./shell.js";
import { add, clock, sentence } from "./usage.js";
import {
  agent,
  agentName,
  data,
  modelName,
  page,
  paused,
  picked,
  queue,
  running,
  save,
  session,
  set,
  state,
  unseen,
} from "./state.js";

export function createRuns({ alertAway, configure, progress, redraw, usage }) {
  // Start reading at the top of the newest answer.
  function showAnswer() {
    const answers = main.querySelectorAll("article");
    if (answers.length > 1) [...answers].at(-1).scrollIntoView();
    else main.scrollTop = 0;
  }
  // A message written while the agent worked is sent after a good answer. After
  // a failed or stopped one it goes back to the reply box instead.
  function takeNext(s) {
    const text = s.next;
    delete s.next;
    if (!text) return false;
    if (!s.error) {
      s.messages.push({ role: "user", content: text });
      return true;
    }
    const store =
        [state.real, state.sample].find((d) => d?.history.includes(s)) ?? data,
      name = "reply:" + s.id;
    store.drafts ??= {};
    store.drafts[name] = [text, store.drafts[name]]
      .filter(Boolean)
      .join("\n\n");
    return false;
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
    if (!s.error) s.messages.push({ role: "assistant", content: answer.text });
    if (answer.usage) s.usage = add(s.usage, answer.usage);
    if (answer.model && answer.model !== s.config.model) {
      const missing = modelName(s.config.model),
        instead = modelName(answer.model);
      s.config = { ...s.config, model: answer.model };
      notify(
        `${missing} was not available, so ${instead} answered. To always use another model, open AI agent.`,
      );
    }
    usage.count(usage.tool(s), s.config.provider, answer);
    const more = takeNext(s);
    save();
    if (more) return generate(s, quiet);
    const news = s.title + (s.error ? " needs attention" : " is ready");
    if (!quiet)
      alertAway(
        agents[s.index][0] + (s.error ? " needs attention" : " is ready"),
      );
    if (session === s) {
      render();
      if (!stay()) showAnswer();
      say(news);
      return answer;
    }
    unseen.add(s.id);
    refreshActivity();
    if (!quiet && data.history.includes(s))
      notify(news, [["Open", () => openSession(s)]]);
    return answer;
  }
  function refreshActivity() {
    sidebar();
    if (page === "History" && !session) redraw();
    if (page === "AI tools" && agent === null) render();
  }
  let draining = false,
    current = null,
    finished = [];
  // The queue is kept on this computer, so a limit or a restart cannot lose it.
  function keepQueue() {
    if (!queue.length) set({ paused: null });
    const ids = (current ? [current, ...queue] : queue).map((s) => s.id);
    state.prefs.waiting = { ids, ...paused };
    save();
  }
  const matches = (list) => {
    const n = list.length,
      match = list.every((s) => s.index === 6);
    return `${n} ${match ? "role match" : "session"}${n === 1 ? "" : match ? "es" : "s"}`;
  };
  function enqueue(list) {
    queue.push(...list);
    keepQueue();
    drain();
  }
  async function drain() {
    if (draining) return;
    draining = true;
    while (queue.length && !paused) {
      const s = (current = queue.shift());
      keepQueue();
      const { limit } = (await generate(s, true)) ?? {};
      current = null;
      if (limit) {
        // Everything after it would fail too, so all of them wait.
        unseen.delete(s.id);
        set({
          queue: [s, ...queue],
          paused: { text: s.error, resets: limit.resets, auto: false },
        });
        break;
      }
      finished.push(s);
      // A limit or sign-in problem would fail every session after this one too.
      if (s.error && s.error !== "Stopped") {
        for (const next of queue)
          next.error = "Not started, because the session before it failed.";
        set({ queue: [] });
      }
    }
    draining = false;
    keepQueue();
    const good = finished.filter((s) => !s.error),
      ready = good.length,
      failed = finished.some((s) => s.error && s.error !== "Stopped");
    finished = [];
    // A notice about the pause belongs above whatever page is open.
    if (paused && !dialog.open) render();
    else refreshActivity();
    if (!ready && !failed && !paused) return;
    const done = matches(good) + (ready === 1 ? " is ready" : " are ready");
    const news = paused
      ? (ready ? done + ". " : "") + "The rest wait for your plan's limit"
      : done + (failed ? ". The rest need attention" : "");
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
        picked.clear();
        commit();
        toast(
          paused
            ? "Added to the paused queue in History"
            : added.length === 1
              ? "Comparing 1 role"
              : "Comparing " + added.length + " roles",
        );
        enqueue(added);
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
  const mine = () => queue.filter((s) => data.history.includes(s));
  notices.push(() => {
    if (!paused || !mine().length || !["History", "AI tools"].includes(page))
      return "";
    const { text, resets, auto } = paused,
      later = resets > Date.now();
    return `<div class="notice warn"><span><b>${matches(mine())} waiting.</b> ${esc(sentence(text))}${auto ? ` Continues by itself at ${clock(resets)} if RayJobPrep is open.` : later ? ` The limit resets at ${clock(resets)}.` : ""}</span><span class="quick">${later ? btn("queue-auto", auto ? "Wait for me instead" : "Continue at " + clock(resets)) : ""}${btn("queue-go", "Continue now", "play")}${btn("queue-clear", "Cancel them")}</span></div>`;
  });
  function resume() {
    set({ paused: null });
    drain();
    render();
  }
  setInterval(() => {
    if (paused?.auto && Date.now() >= paused.resets && !dialog.open) resume();
  }, 15000);
  // Pick up what was waiting when the app closed, but start nothing unasked.
  for (const store of [state.real, state.sample])
    for (const s of store?.history ?? []) if (s.next) takeNext(s);
  {
    const {
      ids = [],
      text,
      resets = 0,
      auto = false,
    } = state.prefs.waiting ?? {};
    const list = ids
      .map((id) => state.real.history.find((s) => s.id === id))
      .filter((s) => s?.error);
    if (list.length)
      set({
        queue: list,
        paused: {
          ...{
            text: text || "RayJobPrep closed before these were done.",
            resets,
          },
          auto,
        },
      });
  }
  on({
    "queue-go": resume,
    "queue-auto"() {
      set({ paused: { ...paused, auto: !paused.auto } });
      keepQueue();
      render();
    },
    "queue-clear"() {
      for (const s of queue) s.error = "Stopped";
      set({ queue: [] });
      keepQueue();
      render();
    },
    compareAll() {
      compareMany(found().filter((x) => picked.has(x.id)));
    },
    stop(k) {
      const s = k ? data.history.find((s) => s.id === k) : session;
      if (queue.includes(s)) {
        set({ queue: queue.filter((x) => x !== s) });
        s.error = "Stopped";
        keepQueue();
        render();
      } else api.cancel(s.id);
    },
    session(k) {
      openSession(data.history.find((s) => s.id === k));
    },
  });
  return { enqueue, generate, openSession };
}
