import { day } from "./data.js";
import {
  approved,
  combine,
  open,
  remember,
  repeated,
  suggestPrompt,
  useSuggestions,
} from "./answers.js";
import { followUp } from "./records.js";
import { keepSent } from "./sent.js";

const blocked = {
  signin:
    "This employer needs you to sign in or create an account. Do that in Chrome, then continue.",
  noform:
    "No application form was found. Open the form in Chrome, then continue.",
  nosubmit:
    "The answers are filled in, but no submit button was found. Finish in Chrome.",
  captcha:
    "The site wants to check that you are human. Complete the check in Chrome.",
  unconfirmed:
    "The site did not confirm the application. Check Chrome for errors before marking it as applied.",
};

// ui.js owns the workspace and dialog, so they are passed in.
export function createApply(ui) {
  const { dialog, esc, btn, modal, toast, save, render, getData, update } = ui;
  // Closing the dialog abandons the run, so late results are ignored.
  let run = 0,
    current;
  // Roles to apply to after this one.
  let rest = [],
    total = 1;
  const live = (id) => id === run && dialog.open;
  const view = (title, html, submit, action) => {
    modal(title, progress() + html, submit, action);
    dialog.querySelector("form").id = "apply";
  };
  const working = (text) =>
    view(
      "Apply to " + current.job.company,
      `<p class="working" role="status">${esc(text)}</p>`,
    );
  // Starts the next role once the browser reports that the dialog closed.
  let waiting = null;
  dialog.addEventListener("close", () => {
    const start = waiting;
    waiting = null;
    if (dialog.open) {
      // Another dialog was opened meanwhile. Do not take its place.
      if (start) toast("Paused. Open Apply to continue.");
      return;
    }
    if (current) run++;
    current = null;
    if (start) return start();
    if (rest.length)
      toast(
        rest.length === 1
          ? "Stopped. 1 role was not started."
          : "Stopped. " + rest.length + " roles were not started.",
      );
    rest = [];
  });
  // Call right after closing the dialog. That event arrives later and would
  // otherwise end the next role, however long a fixed wait is.
  function next() {
    const left = rest;
    rest = [];
    if (left.length)
      waiting = () => {
        rest = left.slice(1);
        begin(left[0]);
      };
  }
  function beginAll(jobs) {
    total = jobs.length;
    rest = jobs.slice(1);
    if (jobs.length) begin(jobs[0]);
  }
  const progress = () =>
    total > 1
      ? `<div class="notice">Role ${total - rest.length} of ${total}${rest.length ? btn("applySkip", "Skip this one") : ""}</div>`
      : "";
  // Each view replaces the last one without ending the run.
  async function begin(job) {
    const id = ++run;
    // Answers by page, since a long form can ask the same thing twice.
    current = { job, data: getData(), page: 0, answers: new Map() };
    if (!(await api.applyInstalled())) {
      if (id === run) setup();
      return;
    }
    if (id === run) await start();
  }
  function start() {
    const mine = current;
    return go(async () => {
      const r = await api.applyStart(mine.job.url);
      mine.started = !r.error;
      return r;
    });
  }
  function setup() {
    view(
      "Set up Simplify once",
      "<p>RayJobPrep applies in its own Chrome profile, separate from your everyday one. Add Simplify Copilot and sign in there once. Chrome remembers it.</p>" +
        btn("applySetup", "Open setup in Chrome", "external-link") +
        "<p>You can also continue without Simplify. RayJobPrep then fills in your saved and approved answers only.</p>",
      start,
      "Start application",
    );
  }
  async function go(step) {
    const id = run,
      { job, data } = current;
    working(
      "Opening the application and filling it in. Leave the Chrome window alone for a moment…",
    );
    const r = await step().catch(() => ({
      error: "Chrome stopped responding.",
    }));
    if (live(id)) return show(r);
    // The employer has it even if this dialog was closed while it was sent.
    if (r.submitted) finish(job, data, true);
    else if (r.filled || (r.blocked && !unsent(r))) {
      askLater(job, data);
      toast(
        "Check Chrome for " + job.company + ", then answer Did you submit?",
      );
    }
  }
  // Nothing has gone to the employer yet.
  const unsent = (r) =>
    !!(r.error || r.fields || ["signin", "noform"].includes(r.blocked));
  async function show(r) {
    const { job, data } = current;
    if (r.error) return stop(r.error, true);
    if (r.submitted) return finish(job, data, true);
    if (r.filled) {
      askLater(job, data);
      const left = rest;
      rest = [];
      dialog.close();
      rest = left;
      toast(
        "Filled in. Review and submit in Chrome, then answer Did you submit?",
      );
      return next();
    }
    if (r.blocked) return stop(blocked[r.blocked], unsent(r), !unsent(r));
    const id = run;
    if (r.next) current.page++;
    const fields = combine(
      r.fields,
      (data.answers ??= []),
      job,
      r.problems ? current.given : {},
    );
    if (!r.problems && data.autoSubmit && approved(fields))
      return send(fields, {}, true);
    const config = ui.getConfig();
    const questions = open(fields);
    let note = "";
    if (questions.length && config.provider) {
      working(
        "Drafting answers to " +
          questions.length +
          (questions.length === 1 ? " question…" : " questions…"),
      );
      const reply = await api
        .model(
          config,
          crypto.randomUUID(),
          suggestPrompt(questions, data.answers, job, data),
        )
        .catch(() => ({ error: true }));
      ui.count("Application answers", config.provider, reply);
      if (!live(id)) return;
      if (reply.error || !useSuggestions(fields, reply.text))
        note = "Your AI agent could not draft answers this time.";
    } else if (questions.length)
      note = "Connect an AI agent to get suggested answers.";
    review(fields, r, note);
  }
  function control(f, i) {
    const name = `name="f${i}"`,
      required = f.required ? "required" : "";
    if (f.type === "file")
      return f.value
        ? `<input value="${esc(f.value)}" disabled>`
        : `<input type="file" ${name} ${required} accept=".pdf,.doc,.docx,.rtf,.txt">`;
    if (f.options)
      return `<select ${name} ${required}><option value=""></option>${[
        ...new Set([...(f.value ? [f.value] : []), ...f.options]),
      ]
        .map(
          (o) =>
            `<option ${o === f.value ? "selected" : ""}>${esc(o)}</option>`,
        )
        .join("")}</select>`;
    return f.type === "textarea"
      ? `<textarea ${name} ${required}>${esc(f.value)}</textarea>`
      : `<input ${name} ${required} value="${esc(f.value)}">`;
  }
  function review(fields, r, note) {
    const row = (f) =>
      `<label class="answer"><span>${esc(f.label)}<em class="from ${f.source === "Needs you" || f.source === "Suggested" ? "check" : ""}">${esc(f.source)}</em></span>${control(f, fields.indexOf(f))}${f.basis ? `<small>Based on: ${esc(f.basis)}</small>` : ""}</label>`;
    current.shown = fields;
    const order = [
      "Needs you",
      "Suggested",
      "Your answer",
      "On the form",
      "Attached",
      "Saved",
    ];
    const main = fields
      .filter((f) => f.source !== "Optional")
      .sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source));
    const optional = fields.filter((f) => f.source === "Optional");
    const notices = [
      r.problems?.length && "Check these answers: " + r.problems.join(", "),
      r.next && "This is the next page of the application.",
      r.simplify === false &&
        "Simplify did not fill this form, so check every answer.",
      note,
    ].filter(Boolean);
    view(
      "Review application to " + current.job.company,
      notices.map((n) => `<div class="notice">${esc(n)}</div>`).join("") +
        main.map(row).join("") +
        (optional.length
          ? `<details><summary>Optional questions (${optional.length})</summary>${optional.map(row).join("")}</details>`
          : "") +
        `<label class="tick"><input type="checkbox" name="remember" checked>Save these answers for next time</label>
   <label class="tick"><input type="checkbox" name="auto" ${current.data.autoSubmit ? "checked" : ""}>Submit without asking when I have already approved every answer</label>` +
        btn("applyFill", "Fill in only, I’ll submit in Chrome", "", "link"),
      () => accept(fields, true),
      "Approve & submit",
    );
  }
  async function accept(fields, submit) {
    const form = dialog.querySelector("form"),
      { data, job } = current;
    if (!form.reportValidity()) return;
    const files = {};
    for (const [i, f] of fields.entries()) {
      const el = form.elements["f" + i];
      if (!el) continue;
      if (f.type !== "file") f.value = el.value.trim();
      else if (el.files[0]) {
        if (el.files[0].size > 12000000)
          return toast("Choose a file under 12 MB.");
        files[f.key] = {
          name: el.files[0].name,
          type: el.files[0].type,
          bytes: new Uint8Array(await el.files[0].arrayBuffer()),
        };
      }
    }
    data.autoSubmit = form.elements.auto.checked;
    if (form.elements.remember.checked)
      for (const f of fields)
        if (f.type !== "file" && f.value && !repeated(fields, f))
          remember(data.answers, f, job, f.value);
    save();
    return send(fields, files, submit);
  }
  const from = {
    "Needs you": "You",
    Optional: "You",
    Suggested: "Suggested by AI",
  };
  function send(fields, files, submit) {
    const { job, data, page, answers } = current;
    const record = data.jobs.find((j) => j.id === job.id);
    const asked = record?.opened;
    for (const f of fields) {
      const answer = files[f.key]?.name ?? f.value,
        key = page + f.key;
      if (!answer || f.type === "password") answers.delete(key);
      // Approved once already, so it still comes from where it did then.
      else if (answers.get(key)?.answer !== answer)
        answers.set(key, {
          ...{ question: f.label, answer, source: from[f.source] ?? f.source },
        });
    }
    if (record) {
      keepSent(record, {
        answers: [...answers.values()],
        resume: data.resume ?? "",
      });
      save();
    }
    const given = Object.fromEntries(
      fields.filter((f) => f.type !== "file").map((f) => [f.key, f.value]),
    );
    current.given = given;
    // Noted before it goes out. Closing this dialog, or the app, must not make
    // it look as if nothing was sent.
    if (submit) askLater(job, data);
    return go(async () => {
      const r = await api.applyFill(given, files, submit);
      // The form came back, so the employer does not have it yet.
      if (submit && unsent(r) && !asked && record?.status === "Saved") {
        record.opened = "";
        save();
        render();
      }
      return r;
    });
  }
  // It may have been sent, so Overview asks until there is an answer.
  function askLater(job, data) {
    const record = data.jobs.find((j) => j.id === job.id);
    if (record?.status !== "Saved") return;
    record.opened = day();
    save();
    render();
  }
  function stop(message, again, maybeSent) {
    if (maybeSent) askLater(current.job, current.data);
    view(
      "Your turn in Chrome",
      `<p>${esc(message)}</p>` +
        (maybeSent ? btn("applyDone", "I submitted it", "check") : "") +
        btn(
          "simplify:jobs:" + current.job.id,
          "Open in my everyday Chrome",
          "external-link",
          "link",
        ),
      again
        ? () => (current.started ? go(() => api.applyResume()) : start())
        : undefined,
      "Continue",
    );
  }
  function finish(job, data, confirmed) {
    const record = data.jobs.find((j) => j.id === job.id);
    if (record?.status === "Saved")
      update(record, { status: "Applied", date: day(), ...followUp(record) });
    if (confirmed && record?.sent) record.sent.confirmed = true;
    const mine = current?.job === job,
      left = rest;
    if (mine) {
      rest = [];
      dialog.close();
      rest = left;
    }
    save();
    render();
    toast("Applied to " + job.company);
    if (mine) next();
  }
  function manage() {
    const data = getData(),
      list = (data.answers ??= []);
    modal(
      "Saved answers",
      (list.length
        ? list
            .map(
              (a, i) =>
                `<label class="answer"><span>${esc(a.question)}${a.company ? `<em class="from">${esc(a.company)} only</em>` : ""}</span>${/\n/.test(a.answer) || a.answer.length > 60 ? `<textarea name="a${i}">${esc(a.answer)}</textarea>` : `<input name="a${i}" value="${esc(a.answer)}">`}</label>`,
            )
            .join("") + "<p>Clear an answer to delete it.</p>"
        : "<p>Answers you approve while applying are saved here.</p>") +
        `<label class="tick"><input type="checkbox" name="auto" ${data.autoSubmit ? "checked" : ""}>Submit without asking when I have already approved every answer</label>`,
      (v) => {
        data.answers = list
          .map((a, i) => ({ ...a, answer: v["a" + i].trim() }))
          .filter((a) => a.answer);
        data.autoSubmit = v.auto === "on";
        dialog.close();
        save();
        render();
      },
    );
  }
  function skip() {
    const left = rest;
    rest = [];
    dialog.close();
    rest = left;
    next();
  }
  return {
    begin: (job) => {
      total = 1;
      rest = [];
      return begin(job);
    },
    beginAll,
    skip,
    manage,
    done: () => finish(current.job, current.data),
    fillOnly: () => accept(current.shown, false),
    setup: async () => {
      const r = await api.applySetup();
      if (r.error) toast(r.error);
    },
  };
}
