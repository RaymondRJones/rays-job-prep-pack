// Applying in everyday Chrome: progress, questions that are asked once, and
// the review of every answer before anything is sent. assist.cjs does the work.
import { day, standing, resumeFor } from "./data.js";
import { followUp, logged, onSimplify, update } from "./records.js";
import { gallery, keepSent } from "./sent.js";
import { clock, sentence } from "./usage.js";
import {
  answerable,
  answerPrompt,
  gaps,
  readAnswers,
  remember,
  shareable,
} from "./answers.js";

const steps = {
  signin: "The employer's site needs you to sign in or create an account.",
  captcha: "The site wants to check that you are human.",
  closed: "This job no longer takes applications.",
  nochrome: "Claude cannot reach Chrome on this computer.",
  failed: "Claude could not finish this form.",
};

export function createAssist(ui) {
  const { esc, icon, btn, modal, toast } = ui;
  // Someone may use another Chrome profile folder, so they can go on anyway.
  let skipped = false;
  // One application at a time. The others wait here.
  let run = null,
    queue = [],
    // The last one that was sent, for a phone that was away meanwhile.
    last = "";
  const redraw = () => {
    if (ui.page() === "Apply") ui.render();
    ui.changed();
  };
  // Jobs left from before the app closed, or put aside at a plan's limit.
  let left = ui.local().applying?.ids ?? [],
    why = ui.local().applying?.why ?? "";
  function keep() {
    const ids = [...new Set([...(run ? [run.job] : []), ...queue, ...left])];
    ui.local().applying = { ids, why };
    ui.save();
  }
  const active = (id) => run?.job === id || queue.includes(id);
  // One that may have been sent is never started again. Overview asks about it.
  const waiting = () =>
    left.filter((id) => {
      const job = ui.data().jobs.find((x) => x.id === id);
      return job?.status === "Saved" && !job.opened && !active(id);
    });
  // The plan ran out before anything was sent, so the job can start over.
  function pause(r) {
    left = [run.job, ...queue, ...left];
    why =
      sentence(r.error) +
      (r.limit.resets ? ` Try again after ${clock(r.limit.resets)}.` : "");
    queue = [];
    api.assistStop(run.id);
    run = null;
    keep();
    redraw();
    ui.notify("Applying is paused. Open Apply to continue.");
    ui.alert("Your plan’s limit was reached, so applying is paused");
  }
  const count = (r) => ui.count("Filling in applications", "Claude Code", r);
  const record = () => run?.store.jobs.find((x) => x.id === run.job);

  function needs(have, ids) {
    const row = (ok, name, text, url) =>
      `<li class="${ok ? "ok" : ""}">${icon(ok ? "check" : "puzzle", 18)}<span><b>${name}</b><br>${text}</span>${ok ? "" : btn("assist-get:" + url, "Add to Chrome", "external-link")}</li>`;
    modal(
      "One thing before the first application",
      `<p>Claude fills in the form in your Chrome. Chrome needs these two free extensions. Add what is missing, sign in there, then continue.</p><ul class="needs">${row(have.helper, "Claude in Chrome", "Lets Claude work in the page.", "claude")}${row(have.simplify, "Simplify Copilot", "Fills in your details.", "simplify")}</ul>`,
      async () => {
        skipped = true;
        await ui.close();
        start(ids);
      },
      "Continue",
    );
  }
  function begin(ids) {
    start(ids);
  }
  // Asks only for what this computer is missing.
  async function start(ids) {
    const have = await api.assistReady();
    if (!have.claude) return ui.manual(ids);
    if (!have.helper || !have.simplify) {
      if (!skipped) return needs(have, ids);
    }
    queue.push(...ids.filter((id) => !active(id)));
    left = left.filter((id) => !active(id));
    if (!run) return next();
    keep();
    redraw();
  }
  function facts(job) {
    const data = ui.data(),
      answers = data.standing ?? {};
    return {
      job: {
        company: job.company,
        title: job.name,
        location: job.location ?? "",
        description: job.notes ?? "",
      },
      standingAnswers: standing
        .filter(({ key }) => answers[key])
        .map(({ key, label }) => ({ question: label, answer: answers[key] }))
        .concat(
          data.linkedin
            ? { question: "LinkedIn link", answer: data.linkedin }
            : [],
        ),
      savedAnswers: (data.answers ?? [])
        .filter(
          (a) =>
            shareable(a) &&
            (!a.company ||
              a.company.toLowerCase() === job.company.trim().toLowerCase()),
        )
        .map(({ question, answer }) => ({ question, answer })),
      resume: resumeFor(data, job) ?? "",
      // Only the ones the person allowed, without open questions.
      stories: (data.stories ?? [])
        .filter((x) => x.use && !/\[[^\]]+\]/.test(x.text))
        .map(({ title, text }) => ({ title, text })),
    };
  }
  async function next() {
    const id = queue.shift(),
      store = ui.data(),
      job = store.jobs.find((x) => x.id === id);
    if (!job) {
      if (queue.length) return next();
      run = null;
      keep();
      return redraw();
    }
    last = "";
    const mine = (run = {
      ...{ id: crypto.randomUUID(), job: id, store, step: "find" },
      ...{ text: "Looking for the employer's form", since: Date.now() },
      // The newest picture of the page, and the ones of the form as it is now.
      ...{ steps: [], live: "", shots: [], browser: "" },
    });
    keep();
    redraw();
    // Ask the employer's board first, so nobody waits for a closed job.
    if (ui.link(job.channel)) {
      const seen = await api.jobLook(ui.link(job.channel)).catch(() => ({}));
      if (run !== mine) return;
      if (seen.open === false) return halt(steps.closed, "closed");
      if (seen.description && !job.notes?.trim()) {
        job.notes = seen.description;
        ui.save();
      }
    }
    let url = onSimplify(job.channel) ? "" : ui.link(job.channel),
      limits = [];
    if (!url) {
      // Tells jobs with the same title apart, and helps every other tool.
      if (job.simplify && !job.notes?.trim()) {
        const r = await api
          .simplify("details", { id: job.simplify }, ui.config(), mine.id)
          .catch(() => ({}));
        if (run !== mine) return;
        if (r.description) job.notes = r.description;
      }
      const { company, name: title, location = "", pay = "" } = job;
      const found = await api
        .assistFind(
          mine.id,
          {
            ...{ company, title, location, pay },
            description: job.simplify ? job.notes.slice(0, 3000) : "",
          },
          ui.config(),
        )
        .catch((e) => ({ error: e.message }));
      count(found);
      if (run !== mine) return;
      if (found.limit) return pause(found);
      if (found.elsewhere) return halt(found.error, "chrome");
      if (found.error || !found.url)
        return halt(
          found.error ||
            "Claude could not find this job on the employer's own site.",
          "find",
        );
      ({ url, limits } = found);
      // The description helps every other tool as well.
      if (!job.notes?.trim()) job.notes = found.description;
      job.channel = url;
      ui.save();
    }
    mine.limits = limits;
    mine.step = "fill";
    mine.text = "Opening the form in your Chrome";
    redraw();
    show(
      mine,
      await api
        .assistFill(mine.id, { url, ...facts(job) }, ui.config())
        .catch((e) => ({ error: e.message })),
    );
  }
  const asks = () => record().company + " needs you in Apply";
  function halt(message, step) {
    run.step =
      { find: "lost", closed: "closed", chrome: "chrome" }[step] ?? "stuck";
    run.text = message;
    redraw();
    ui.notify(asks());
    ui.alert(
      ["lost", "closed"].includes(run.step)
        ? "An application could not be filled in"
        : "An application needs you at your computer",
    );
  }
  // Says how much is left to do, and never where someone applies, since others
  // may see the screen.
  function ready({ result, typed }) {
    const open = result.missing.filter(
      (x, i) => x.required && !typed["m" + i]?.trim(),
    ).length;
    ui.alert(
      "An application is ready to check" +
        (open
          ? `. ${open === 1 ? "1 question needs" : open + " questions need"} your answer`
          : ""),
    );
  }
  async function show(mine, r) {
    count(r);
    if (run !== mine) return;
    if (r.limit) return pause(r);
    if (r.elsewhere) return halt(r.error, "chrome");
    if (r.error) return halt(r.error);
    if (r.status === "nochrome") return halt(steps.nochrome, "chrome");
    if (r.status !== "ready")
      return halt([steps[r.status], r.note].filter(Boolean).join(" "));
    mine.result = r;
    mine.shots = r.shots ?? [];
    if (!(await check(mine, "Filled in. Check it before it is sent."))) return;
    ready(mine);
    if (ui.page() === "Apply" && !document.querySelector("dialog").open)
      review();
    else
      ui.notify(record().company + " is ready to check", [["Review", review]]);
  }
  const agree = (x) =>
    /^(privacy|interviewAi)$/.test(x.about) && x.options.length < 2;
  const draft = (x) => /^draft/i.test(x.source);
  // What is written in the final check, by field, and where AI answers came
  // from. Kept with the run, so closing the dialog loses nothing.
  const dialog = () => document.querySelector("dialog");
  const origin = ({ answer, guess, basis }) =>
    !answer
      ? "Needs you. " + (basis || "AI could not tell from what it knows.")
      : (guess ? "A guess, so check it. " : "Written by AI. ") +
        (gaps(answer) ? "Replace the parts in [brackets]. " : "") +
        (basis && "Based on: " + basis);
  // The questions an agent may answer. "name" is the field in the dialog.
  const questions = ({ missing, fields }) => [
    ...missing.flatMap((x, i) =>
      !agree(x) && answerable(x.question) ? [{ ...x, name: "m" + i }] : [],
    ),
    ...fields.flatMap((x, i) =>
      draft(x) && answerable(x.question)
        ? [{ question: x.question, long: true, name: "f" + i }]
        : [],
    ),
  ];
  // The form can come back with other questions in the same places.
  function settled(mine) {
    const { missing, fields } = mine.result;
    const asked = JSON.stringify(
      [missing, fields].flat().map((x) => x.question),
    );
    if (mine.asked === asked) return;
    mine.typed = { notes: mine.typed?.notes };
    mine.why = {};
    mine.asked = asked;
  }
  const provider = () => ui.config().provider || "Claude Code";
  // Asks the agent. Answers in the order of "list", or what went wrong.
  async function suggest(mine, list, notes, id) {
    const config = ui.config().provider
      ? ui.config()
      : { provider: "Claude Code", model: "" };
    const r = await api
      .model(
        config,
        id,
        answerPrompt(list, { ...facts(record()), limits: mine.limits }, notes),
      )
      .catch((e) => ({ error: e.message }));
    ui.count("Answering application questions", config.provider, r);
    if (r.error)
      return { error: "That did not work. " + r.error.slice(0, 300) };
    const found = readAnswers(r.text ?? "", list);
    return found
      ? { found }
      : { error: "The answer could not be read. Try again." };
  }
  // Fills in what is still empty, and says where each answer came from.
  async function prefill(mine, notes = "") {
    const list = questions(mine.result).filter(
      (x) => x.name[0] === "m" && !mine.typed[x.name]?.trim(),
    );
    if (!list.length) return {};
    const id = (mine.asking = crypto.randomUUID()),
      late = setTimeout(() => api.cancel(id), 180000),
      look = mine.look;
    const { found, error } = await suggest(mine, list, notes, id);
    clearTimeout(late);
    if (mine.asking === id) mine.asking = "";
    if (run !== mine || mine.look !== look || error) return { error };
    for (const [i, x] of list.entries()) {
      // Written meanwhile, which counts for more.
      if (mine.typed[x.name]?.trim()) continue;
      if (found[i].answer) mine.typed[x.name] = found[i].answer;
      mine.why[x.name] = origin(found[i]);
    }
    return {};
  }
  // Ready for the person, with a suggestion for each open question.
  async function check(mine, text) {
    settled(mine);
    mine.step = "fill";
    mine.text = "Suggesting answers to the open questions";
    redraw();
    await prefill(mine, mine.typed.notes);
    if (run !== mine) return false;
    // Names this form, so an approval can never count for another one.
    mine.look = crypto.randomUUID();
    mine.step = "review";
    mine.text = text;
    redraw();
    return true;
  }
  // Answers one question, or every one that is still empty.
  async function answer(only) {
    const mine = run,
      form = dialog().querySelector("form"),
      el = (name) => form.elements[name],
      status = form.querySelector("#answer-status");
    const list = questions(mine.result)
      .filter((x) => (only ? x.name === only : !el(x.name).value.trim()))
      .map((x) => ({ ...x, soFar: el(x.name).value.trim() }));
    if (!list.length) {
      status.textContent = "Every question AI may answer has an answer.";
      return;
    }
    const id = crypto.randomUUID(),
      stop = () => api.cancel(id),
      buttons = [...form.querySelectorAll('[data-do^="assist-answer"]')];
    dialog().addEventListener("close", stop, { once: true });
    for (const b of buttons) b.disabled = true;
    status.textContent = `${provider()} is answering ${list.length === 1 ? "1 question" : list.length + " questions"}. Close this to stop.`;
    const { found, error } = await suggest(
      mine,
      list,
      el("notes").value.trim(),
      id,
    );
    dialog().removeEventListener("close", stop);
    // Closed or sent meanwhile.
    if (run !== mine || !form.isConnected) return;
    for (const b of buttons) b.disabled = false;
    if (error) {
      status.textContent = error;
      return;
    }
    let done = 0;
    for (const [i, x] of list.entries()) {
      // Typed while the agent was working, which counts for more.
      if (el(x.name).value.trim() !== x.soFar) continue;
      const a = found[i];
      if (a.answer) {
        el(x.name).value = mine.typed[x.name] = a.answer;
        done++;
      }
      mine.why[x.name] = origin(a);
      form.querySelector("#why-" + x.name).textContent = mine.why[x.name];
    }
    const left = list.length - done;
    status.textContent =
      `${done === 1 ? "1 answer" : done + " answers"} filled in. Check each one.` +
      (left
        ? ` ${left === 1 ? "1 question needs" : left + " questions need"} you. Add a note and try again, or answer there.`
        : "");
  }
  function review() {
    ui.retract(review);
    const { fields, missing, agreed, note } = run.result,
      { limits = [] } = run,
      job = record(),
      mine = run;
    const helped = questions(run.result);
    // Speak, ask AI, and a line on where the answer came from.
    const help = (name, x) => {
      const ai = helped.some((h) => h.name === name),
        say = !x.options?.length;
      return ai || say
        ? `<div class="answer-help">${say ? speak(name) : ""}${ai ? btn("assist-answer:" + name, name[0] === "f" ? "Rewrite with AI" : "Answer with AI", "sparkles", "link") : ""}<small id="why-${name}" role="status">${esc(mine.why[name])}</small></div>`
        : "";
    };
    // Text can be spoken instead. Choices can be told in the notes.
    const speech = (name) => `data-speech="apply:${mine.id}:${name}"`,
      speak = (name) => ui.speak(`apply:${mine.id}:${name}`, name !== "notes");
    const input = (x, name, first = "", value = mine.typed[name] ?? first) =>
      x.options?.length
        ? `<select name="${name}" ${x.required ? "required" : ""}><option value="">Choose</option>${x.options.map((o) => `<option ${o === value ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`
        : x.long || draft(x)
          ? `<textarea name="${name}" ${speech(name)} ${x.required ? "required" : ""}>${esc(value)}</textarea>`
          : `<input name="${name}" ${speech(name)} value="${esc(value)}" ${x.required ? "required" : ""}>`;
    modal(
      "Send this to " + job.company + "?",
      `<p id="final">${esc(job.name)}. The form is filled in and open in your Chrome. Nothing has been sent.</p>` +
        (limits.length
          ? `<div class="notice warn">This job says: ${esc(limits.join(" · "))}</div>`
          : "") +
        (note ? `<div class="notice">${esc(note)}</div>` : "") +
        (helped.length
          ? `<h3>Answer with AI</h3><label>Notes for AI (optional)<textarea name="notes" ${speech("notes")} maxlength="4000" placeholder="Type or say what AI cannot know. For example: Pacific time, fine with on-call, no side work, remote since 2021.">${esc(mine.typed.notes)}</textarea></label>${speak("notes")}<div class="quick">${btn("assist-answers", "Answer all with AI", "sparkles")}</div><p class="hint" id="answer-status" role="status">Sends the questions, this job, your notes, resume, details, saved answers and the stories you allowed to ${esc(provider())}. Fills in only what is empty, for you to check.</p>`
          : "") +
        (missing.length
          ? `<h3>Needs your answer</h3>${Object.keys(mine.why).length ? "<p>AI suggested what it could. Edit anything, and check the guesses.</p>" : ""}${missing.map((x, i) => (agree(x) ? `<label class="check"><input type="checkbox" name="m${i}" value="${esc(x.options[0] ?? "I agree")}" ${x.required ? "required" : ""}><span>${esc(x.question)}</span></label>` : `<label>${esc(x.question)}${x.required ? "" : " (optional)"}${input(x, "m" + i)}</label>${help("m" + i, x)}`)).join("")}<label class="check"><input type="checkbox" name="keep" checked>Remember these for next time</label>`
          : "") +
        (mine.shots.length
          ? `<h3>The form in Chrome</h3>${gallery(mine.shots)}`
          : "") +
        (fields.some(draft)
          ? `<h3>Written for you</h3><p>Check that every word is true. You can edit them here.</p>${fields.map((x, i) => (draft(x) ? `<label>${esc(x.question)}${input(x, "f" + i, x.value)}</label>${help("f" + i, x)}` : "")).join("")}`
          : "") +
        (agreed.length
          ? `<h3>Agreed for you</h3><ul class="names">${agreed.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`
          : "") +
        `<details ${missing.length ? "" : "open"}><summary>All answers (${fields.length})</summary><p>Is a name or contact detail wrong? ${btn("assist-setup", "Change my details", "", "link")}</p><dl class="facts sent-answers">${fields.map((x) => `<div><dt>${esc(x.question)}</dt><dd>${esc(x.value) || "Empty"}<small>${esc(x.source)}</small></dd></div>`).join("")}</dl></details>`,
      (v) => {
        if (run !== mine || mine.step !== "review") return ui.close();
        const wrong = mistake(mine, v);
        if (wrong) {
          dialog().querySelector(`[name=${wrong.name}]`).focus();
          return ui.problem(wrong.error);
        }
        ui.close();
        approve(mine, v);
      },
      "Submit application",
      btn("assist-leave", "Finish it myself in Chrome") +
        '<span class="spacer"></span>' +
        btn("close", "Not yet"),
    );
    const form = dialog().querySelector("form");
    form.oninput = form.onchange = (e) => {
      if (
        /^(notes|[mf]\d+)$/.test(e.target.name) &&
        e.target.type !== "checkbox"
      )
        mine.typed[e.target.name] = e.target.value;
    };
  }
  // What still has to change before this may be sent.
  function mistake(mine, v) {
    const gap = questions(mine.result).find(
      (x) => mine.why[x.name] && gaps(v[x.name] ?? ""),
    );
    return (
      gap && {
        name: gap.name,
        error: "Replace the parts in [brackets] before sending.",
      }
    );
  }
  // The person approved this one application, here or on their phone.
  async function approve(mine, v, by = "") {
    const { fields, missing } = mine.result,
      job = record();
    // Right away, so a second yes finds nothing to approve.
    mine.step = "send";
    mine.text = "Sending your application";
    mine.by = by;
    const answers = [
      ...missing.flatMap((x, i) =>
        v["m" + i]?.trim()
          ? [{ question: x.question, answer: v["m" + i].trim(), x }]
          : [],
      ),
      ...fields.flatMap((x, i) =>
        draft(x) && v["f" + i] !== undefined
          ? [
              {
                question: x.question,
                answer: v["f" + i].trim(),
                x: { long: true },
              },
            ]
          : [],
      ),
    ];
    if (v.keep || fields.some(draft))
      for (const { question, answer, x } of answers)
        if ((v.keep || x.long) && !/\b(sign|signature|certif)/i.test(question))
          remember(
            (mine.store.answers ??= []),
            { label: question, type: x.long ? "textarea" : "text" },
            job,
            answer,
          );
    // My details remembers the ones it has a place for.
    if (v.keep)
      for (const { answer, x } of answers) {
        const known = standing.find((s) => s.key === x.about),
          value = agree(x) ? "Always accept" : answer;
        if (known && (!known.options || known.options.includes(value)))
          (mine.store.standing ??= {})[known.key] = value.slice(0, 500);
      }
    settle(
      mine,
      missing.map((x, i) => v["m" + i]?.trim() ?? ""),
      fields.map((x, i) => (draft(x) ? v["f" + i]?.trim() : undefined)),
    );
    keepSent(job, mine.store, filled(mine));
    // Saved first, so a crash cannot lead to sending it twice.
    job.opened = day();
    redraw();
    if (!(await ui.save())) {
      delete job.opened;
      if (run !== mine) return { error: "It was stopped." };
      mine.step = "review";
      mine.text = "This could not be saved, so nothing was sent.";
      redraw();
      return { error: mine.text };
    }
    if (run !== mine) return { error: "It was stopped." };
    submit(
      mine,
      answers.map(({ question, answer }) => ({ question, answer })),
    );
    return {};
  }
  // Puts what the person wrote into the list of answers.
  function settle(mine, given, edited) {
    const { fields, missing } = mine.result;
    const next = fields.map((x, i) =>
      edited[i] === undefined || edited[i] === x.value
        ? x
        : { ...x, value: edited[i], source: "Draft, edited by you" },
    );
    const used = new Set();
    for (const [i, x] of missing.entries()) {
      if (!given[i]) continue;
      const answer = { question: x.question, value: given[i], source: "You" },
        at = fields.findIndex(
          (f, n) => f.question === x.question && !used.has(n),
        );
      used.add(at);
      if (at < 0) next.push(answer);
      else next[at] = answer;
    }
    mine.result = { ...mine.result, fields: next };
  }
  const filled = (mine) => ({
    answers: mine.result.fields.map(({ question, value, source }) => ({
      ...{ question, answer: value, source },
    })),
    agreed: mine.result.agreed,
    steps: mine.steps,
  });
  // Kept apart from the record, because pictures are large.
  async function keepShots(mine, job) {
    if (!mine.shots.length || !job.sent) return;
    try {
      await api.saveShots(job.id, mine.shots);
      job.sent.shots = mine.shots.length;
      ui.save();
    } catch {
      // Every answer is saved, so this must not look like a failed application.
    }
  }
  async function submit(mine, answers) {
    const r = await api
      .assistSubmit(mine.id, answers)
      .catch((e) => ({ error: e.message }));
    count(r);
    if (run !== mine) return;
    const job = record();
    // These show what was really sent, with the last changes.
    mine.shots = r.shots ?? [];
    await keepShots(mine, job);
    if (run !== mine) return;
    if (r.submitted) {
      update(job, { status: "Applied", date: day(), ...followUp(job) });
      job.sent.confirmed = true;
      const agreed = mine.result.agreed;
      Object.assign(
        job,
        logged(job, {
          at: day(),
          note:
            "Applied in Chrome." +
            (r.confirmation ? " " + r.confirmation : "") +
            (mine.by ? ` You approved it on ${mine.by}.` : "") +
            (agreed.length ? " Agreed to: " + agreed.join("; ") + "." : ""),
        }),
      );
      ui.save();
      ui.notify("Applied to " + job.company);
      last = "Applied to " + job.company + ".";
      return done();
    }
    // Still on the form, with something to fix, so it was not sent.
    if (!r.error && r.missing.length) {
      delete job.opened;
      mine.result = { ...mine.result, missing: r.missing, note: r.note };
      ui.save();
      if (
        await check(
          mine,
          "The form needs something else before it can be sent.",
        )
      )
        ready(mine);
      return;
    }
    mine.step = "unsure";
    mine.text =
      (r.error || r.note || "The page did not confirm it.") +
      " It may have been sent, so check the tab in Chrome before trying again.";
    ui.save();
    redraw();
    ui.alert("Check whether an application was sent");
  }
  const where = () => (run.browser ? "Using Chrome: " + run.browser : "");
  const preview = () =>
    `<figure class="live" ${run.live ? "" : "hidden"}><img id="assist-shot" ${run.live ? `src="${run.live}"` : ""} alt="The page Claude is working on in Chrome"><figcaption>What Claude last saw in Chrome. It changes each time Claude looks.</figcaption></figure>`;
  function done() {
    if (run) {
      if (run.asking) api.cancel(run.asking);
      api.assistStop(run.id);
      ui.retract(asks());
    }
    run = null;
    if (queue.length) return next();
    keep();
    redraw();
  }
  function card() {
    if (!run) {
      const n = waiting().length;
      if (!n) return "";
      return `<section class="assist" aria-label="Waiting to apply"><div class="pending">${icon("circle-exclamation-point", 20)}<div><b>${n === 1 ? "1 application is" : n + " applications are"} waiting</b><p>${esc(why || "RayJobPrep closed before this was done. Nothing was sent.")}</p></div></div><div class="quick">${btn("assist-continue", "Continue", "play", "primary")}${btn("assist-forget", "Not now", "x")}</div></section>`;
    }
    const job = record(),
      working = ["find", "fill", "send"].includes(run.step);
    return `<section class="assist" aria-label="Applying now"><div class="pending">${working ? '<span class="spin"></span>' : icon(run.step === "review" ? "list-checks" : "circle-exclamation-point", 20)}<div><b>${esc(job.name)} · ${esc(job.company)}</b><p id="assist-text" role="status">${esc(run.text)}</p>${working ? "<p>You can keep using this app. Leave the tab Claude opened in Chrome alone.</p>" : ""}<p class="hint" id="assist-where">${esc(where())}</p></div>${working ? `<time data-since="${run.since}" aria-hidden="true"></time>` : ""}</div>${run.step === "chrome" ? `<ol class="steps"><li>Open Chrome on this computer, in the profile you use every day.</li><li>Click the Claude extension and sign in with the same account as Claude Code.</li><li>If you just added the extension, quit Chrome completely once and open it again.</li></ol>` : ""}<div class="quick">${
      run.step === "review"
        ? btn("assist-review", "Check and send", "list-checks", "primary")
        : run.step === "stuck"
          ? btn("assist-resume", "I did my part, continue", "play", "primary")
          : run.step === "lost"
            ? btn(
                "assist-open",
                "Open it in Chrome",
                "external-link",
                "primary",
              )
            : run.step === "unsure"
              ? btn("assist-open", "Did it go through?", "", "primary")
              : run.step === "closed"
                ? btn("assist-gone", "Remove this job", "x", "primary")
                : ""
    }${run.step === "chrome" ? btn("assist-again", "Try again", "refresh-cw", "primary") : ""}${btn("assist-stop", working ? "Stop" : "Leave this one", "square")}</div>${preview()}${queue.length ? `<p class="hint">${queue.length === 1 ? "1 more job waits" : queue.length + " more jobs wait"} behind this one.</p>` : ""}</section>`;
  }
  api.onProgress((id, now) => {
    if (now.stage !== "assist" || run?.id !== id) return;
    if (now.image) {
      run.live = now.image;

      const img = document.querySelector("#assist-shot");
      if (img) {
        img.src = now.image;
        img.parentElement.hidden = false;
      }
      return;
    }
    if (now.browser) {
      run.browser = now.browser;
      run.steps.push("Used Chrome: " + now.browser);
      const el = document.querySelector("#assist-where");
      if (el) el.textContent = where();
      return;
    }

    if (!["find", "fill", "send"].includes(run.step)) return;
    const step = now.site ? "Opened " + now.site : now.text;
    if (run.steps.at(-1) !== step && run.steps.length < 200)
      run.steps.push(step);
    run.text = now.text;
    ui.changed();
    const el = document.querySelector("#assist-text");
    if (el && el.textContent !== now.text) el.textContent = now.text;
  });
  const actions = {
    async "assist-get"(name) {
      const url = {
        claude: "https://claude.com/chrome",
        simplify: "https://simplify.jobs/copilot",
      }[name];
      if ((await api.open(url, "chrome")) !== true)
        ui.problem("Couldn’t open Google Chrome.");
    },
    "assist-review": review,
    "assist-answers": () => void answer(),
    "assist-answer": (name) => void answer(name),
    "assist-continue"() {
      why = "";
      begin(waiting());
    },
    // They stay saved roles, so nothing is lost.
    "assist-forget"() {
      left = [];
      why = "";
      keep();
      redraw();
    },
    async "assist-resume"() {
      const mine = run;
      ui.retract(asks());
      mine.step = "fill";
      mine.text = "Continuing in Chrome";
      redraw();
      show(mine, await api.assistResume(mine.id));
    },
    // Ends Claude's part and hands the job to the person.
    async "assist-open"(k, id, button) {
      const mine = run;
      button.disabled = true;
      // The question opens first, so it cannot replace the next job's check.
      if (mine.step === "unsure") ui.asked(mine.job);
      else await ui.everyday(mine.job);
      if (run === mine) done();
    },
    "assist-again"() {
      queue.unshift(run.job);
      done();
    },
    "assist-gone"() {
      const job = record();
      update(job, { status: "Dismissed" });
      Object.assign(
        job,
        logged(job, { at: day(), note: "The employer closed it." }),
      );
      ui.save();
      done();
    },
    "assist-leave"() {
      keepSent(record(), run.store, filled(run));
      record().opened = day();
      ui.save();
      ui.close();
      toast(
        "It is open in Chrome. Answer Did you submit it? when you are done.",
      );
      done();
    },
    "assist-stop"() {
      if (run.step === "send") record().opened = day();
      ui.save();
      done();
    },
  };
  // Starts the form over, while it waits to be checked and nothing was sent.
  const again = () =>
    run?.step === "review" && !record()?.opened
      ? () => run?.step === "review" && actions["assist-again"]()
      : null;
  // Words spoken into the final check, which has closed since.
  function late(name, add) {
    const [, id, field] = name.split(":");
    if (run?.id === id && run.typed)
      run.typed[field] = add(run.typed[field] ?? "");
  }
  // What a phone may do with the application that is open now. It can start,
  // check, answer and approve one, and never sees a resume or a screenshot.
  const stale = { error: "This changed on your computer. Open it again." };
  const open = (look) =>
    look && run?.step === "review" && run.look === look ? run : null;
  // The check on the computer would show old answers, so it closes.
  const shut = () => {
    if (dialog().open && dialog().querySelector("#final")) ui.close();
  };
  // Only the questions of this form, and only choices it offers.
  function take(mine, values) {
    const { missing, fields } = mine.result;
    if (typeof values?.notes === "string")
      mine.typed.notes = values.notes.trim().slice(0, 4000);
    for (const [i, x] of missing.entries()) {
      const given = values?.["m" + i],
        choices = agree(x) ? [x.options[0] ?? "I agree"] : x.options;
      if (typeof given !== "string") continue;
      mine.typed["m" + i] = !choices.length
        ? given.trim()
        : choices.includes(given)
          ? given
          : "";
    }
    for (const [i, x] of fields.entries())
      if (draft(x) && typeof values?.["f" + i] === "string")
        mine.typed["f" + i] = values["f" + i].trim();
  }
  function sheet(mine) {
    const { fields, missing, agreed, note } = mine.result,
      job = record();
    const r = {
      ...{ look: mine.look, name: job.name, company: job.company },
      ...{ note: note ?? "", limits: mine.limits ?? [], agreed },
      ...{ notes: mine.typed.notes ?? "", provider: provider() },
      ai: questions(mine.result).some((x) => x.name[0] === "m"),
      missing: missing.map((x, i) => ({
        ...{ name: "m" + i, question: x.question, required: !!x.required },
        ...{ options: x.options, long: !!x.long, agree: agree(x) },
        ...{ value: mine.typed["m" + i] ?? "", why: mine.why["m" + i] ?? "" },
      })),
      drafts: fields.flatMap((x, i) =>
        draft(x)
          ? [
              {
                ...{ name: "f" + i, question: x.question },
                value: mine.typed["f" + i] ?? x.value,
                why: mine.why["f" + i] ?? "",
              },
            ]
          : [],
      ),
      answers: fields
        .filter((x) => !draft(x))
        .map(({ question, value, source }) => ({ question, value, source })),
    };
    // Nothing may be left out of what someone approves.
    return new TextEncoder().encode(JSON.stringify(r)).length > 130000
      ? {
          error: "This form is too long for a phone. Check it on the computer.",
        }
      : { sheet: r };
  }
  const remote = {
    state() {
      const n = run ? 0 : waiting().length,
        job = record();
      return {
        last,
        run: job && {
          ...{ id: run.id, name: job.name, company: job.company },
          ...{ step: run.step, text: run.text.slice(0, 500) },
          look: run.step === "review" ? run.look : "",
          more: queue.length,
        },
        paused: n && {
          count: n,
          why: (why || "RayJobPrep closed before this was done.").slice(0, 300),
        },
      };
    },
    // Why nothing can start, as nobody is at the computer to see a question.
    async blocked() {
      const have = await api.assistReady();
      if (!have.claude)
        return "Applying needs Claude Code on your computer. Set it up there first.";
      if ((!have.helper || !have.simplify) && !skipped)
        return "Chrome on your computer is missing an extension. Choose Apply on one job there first, and it shows which.";
      return "";
    },
    review(look) {
      const mine = open(look);
      return mine ? sheet(mine) : stale;
    },
    async answer(look, values) {
      const mine = open(look);
      if (!mine) return stale;
      if (mine.asking)
        return { error: "AI is still answering. Wait a moment." };
      shut();
      take(mine, values);
      const { error } = await prefill(mine, mine.typed.notes);
      if (open(look) !== mine) return stale;
      return error ? { error } : sheet(mine);
    },
    async submit(look, values, name) {
      const mine = open(look);
      if (!mine) return stale;
      if (mine.asking)
        return { error: "AI is still answering. Wait a moment." };
      const { missing, fields } = mine.result;
      // Every answer has to come back, so none is approved unseen.
      const names = [
        ...missing.map((x, i) => "m" + i),
        ...fields.flatMap((x, i) => (draft(x) ? ["f" + i] : [])),
      ];
      if (names.some((name) => typeof values?.[name] !== "string"))
        return stale;
      take(mine, values);
      const v = { ...mine.typed, keep: values.keep === true };
      if (missing.some((x, i) => x.required && !v["m" + i]))
        return { error: "Answer every required question first." };
      const wrong = mistake(mine, v);
      if (wrong) return { error: wrong.error };
      shut();
      return approve(mine, v, name);
    },
    skip(id) {
      if (run?.id !== id) return stale;
      shut();
      actions["assist-stop"]();
      return {};
    },
    again(id) {
      if (run?.id !== id || run.step !== "chrome") return stale;
      actions["assist-again"]();
      return {};
    },
    resume() {
      if (run || !waiting().length) return stale;
      actions["assist-continue"]();
      return {};
    },
  };
  return {
    actions,
    active,
    remote,
    again,
    late,
    back: () => run?.step === "review" && review(),
    begin,
    card,
    waiting: () => (run ? [] : waiting()),
  };
}
