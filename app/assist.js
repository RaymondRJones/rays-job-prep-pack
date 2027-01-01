// Applying in everyday Chrome: standing answers that are asked once, progress,
// and the review of every answer before anything is sent. assist.cjs does the work.
import { day, standing, resumeFor } from "./data.js";
import { followUp, logged, onSimplify, update } from "./records.js";
import { gallery, keepSent } from "./sent.js";
import { clock, sentence } from "./usage.js";
import { remember, shareable } from "./answers.js";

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
    queue = [];
  const redraw = () => ui.page() === "Apply" && ui.render();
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
  }
  const count = (r) => ui.count("Filling in applications", "Claude Code", r);
  const record = () => run?.store.jobs.find((x) => x.id === run.job);

  function setup() {
    const data = ui.data(),
      now = data.standing ?? {};
    modal(
      "My details",
      `<p>${ui.lock()}</p><p>Used to fill in applications. Connecting Simplify fills in most of it. You are asked once about anything empty, when a form needs it.</p>${standing
        .map(({ key, label, options }) =>
          options
            ? `<label>${label}<select name="${key}">${["", ...options].map((x) => `<option value="${esc(x)}" ${x === (now[key] ?? "") ? "selected" : ""}>${x || "Ask me when it comes up"}</option>`).join("")}</select></label>`
            : `<label>${label}<input name="${key}" maxlength="500" value="${esc(now[key])}"></label>`,
        )
        .join("")}`,
      (v) => {
        data.standing = Object.fromEntries(
          standing.map(({ key }) => [key, (v[key] ?? "").trim()]),
        );
        ui.save();
        ui.close();
        toast("Details saved");
      },
    );
  }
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
        .map(({ key, label }) => ({ question: label, answer: answers[key] })),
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
  }
  function show(mine, r) {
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
    mine.step = "review";
    mine.text = "Filled in. Check it before it is sent.";
    redraw();
    if (ui.page() === "Apply" && !document.querySelector("dialog").open)
      review();
    else
      ui.notify(record().company + " is ready to check", [["Review", review]]);
  }
  const agree = (x) =>
    /^(privacy|interviewAi)$/.test(x.about) && x.options.length < 2;
  const draft = (x) => /^draft/i.test(x.source);
  function review() {
    ui.retract(review);
    const { fields, missing, agreed, note } = run.result,
      { limits = [] } = run,
      job = record(),
      mine = run;
    const input = (x, name, value = "") =>
      x.options?.length
        ? `<select name="${name}" ${x.required ? "required" : ""}><option value="">Choose</option>${x.options.map((o) => `<option ${o === value ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`
        : x.long || draft(x)
          ? `<textarea name="${name}" ${x.required ? "required" : ""}>${esc(value)}</textarea>`
          : `<input name="${name}" value="${esc(value)}" ${x.required ? "required" : ""}>`;
    modal(
      "Send this to " + job.company + "?",
      `<p>${esc(job.name)}. The form is filled in and open in your Chrome. Nothing has been sent.</p>` +
        (limits.length
          ? `<div class="notice warn">This job says: ${esc(limits.join(" · "))}</div>`
          : "") +
        (note ? `<div class="notice">${esc(note)}</div>` : "") +
        (missing.length
          ? `<h3>Needs your answer</h3>${missing.map((x, i) => (agree(x) ? `<label class="check"><input type="checkbox" name="m${i}" value="${esc(x.options[0] ?? "I agree")}" ${x.required ? "required" : ""}><span>${esc(x.question)}</span></label>` : `<label>${esc(x.question)}${x.required ? "" : " (optional)"}${input(x, "m" + i)}</label>`)).join("")}<label class="check"><input type="checkbox" name="keep" checked>Remember these for next time</label>`
          : "") +
        (mine.shots.length
          ? `<h3>The form in Chrome</h3>${gallery(mine.shots)}`
          : "") +
        (fields.some(draft)
          ? `<h3>Written for you</h3><p>Check that every word is true. You can edit them here.</p>${fields.map((x, i) => (draft(x) ? `<label>${esc(x.question)}${input(x, "f" + i, x.value)}</label>` : "")).join("")}`
          : "") +
        (agreed.length
          ? `<h3>Agreed for you</h3><ul class="names">${agreed.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`
          : "") +
        `<details ${missing.length ? "" : "open"}><summary>All answers (${fields.length})</summary><dl class="facts sent-answers">${fields.map((x) => `<div><dt>${esc(x.question)}</dt><dd>${esc(x.value) || "Empty"}<small>${esc(x.source)}</small></dd></div>`).join("")}</dl></details>`,
      (v) => {
        if (run !== mine) return ui.close();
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
            if (
              (v.keep || x.long) &&
              !/\b(sign|signature|certif)/i.test(question)
            )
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
        ui.save();
        ui.close();
        submit(
          mine,
          answers.map(({ question, answer }) => ({ question, answer })),
        );
      },
      "Submit application",
      btn("assist-leave", "Finish it myself in Chrome") +
        '<span class="spacer"></span>' +
        btn("close", "Not yet"),
    );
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
    mine.step = "send";

    mine.text = "Sending your application";
    redraw();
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
            (agreed.length ? " Agreed to: " + agreed.join("; ") + "." : ""),
        }),
      );
      ui.save();
      ui.notify("Applied to " + job.company);
      return done();
    }
    // Still on the form, with something to fix, so it was not sent.
    if (!r.error && r.missing.length) {
      delete job.opened;
      mine.result = { ...mine.result, missing: r.missing, note: r.note };
      mine.step = "review";
      mine.text = "The form needs something else before it can be sent.";
      ui.save();
      return redraw();
    }
    mine.step = "unsure";
    mine.text =
      (r.error || r.note || "The page did not confirm it.") +
      " It may have been sent, so check the tab in Chrome before trying again.";
    ui.save();
    redraw();
  }
  const where = () => (run.browser ? "Using Chrome: " + run.browser : "");
  const preview = () =>
    `<figure class="live" ${run.live ? "" : "hidden"}><img id="assist-shot" ${run.live ? `src="${run.live}"` : ""} alt="The page Claude is working on in Chrome"><figcaption>What Claude last saw in Chrome. It changes each time Claude looks.</figcaption></figure>`;
  function done() {
    if (run) {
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
    const el = document.querySelector("#assist-text");
    if (el && el.textContent !== now.text) el.textContent = now.text;
  });
  const actions = {
    "assist-setup": () => setup(),
    async "assist-get"(name) {
      const url = {
        claude: "https://claude.com/chrome",
        simplify: "https://simplify.jobs/copilot",
      }[name];
      if ((await api.open(url, "chrome")) !== true)
        ui.problem("Couldn’t open Google Chrome.");
    },
    "assist-review": review,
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
  return {
    actions,
    active,
    begin,
    card,
    waiting: () => (run ? [] : waiting()),
  };
}
