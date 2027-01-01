import { agents, stages, contacts, prompt, standing, ways } from "./data.js";

function check(condition) {
  if (!condition) throw Error("Invalid backup");
}
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v) => typeof v === "string";
const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const date = (v) =>
  text(v) &&
  /^\d{4}-\d\d-\d\d$/.test(v) &&
  new Date(v).toISOString().startsWith(v);
const fields = (v, allowed) =>
  check(object(v) && Object.keys(v).every((k) => allowed.includes(k)));
function config(c, optional = false) {
  fields(c, ["provider", "model"]);
  check(
    ["Claude Code", "Codex", "Gemini"].includes(c.provider) ||
      (optional && c.provider === ""),
  );
  check(text(c.model) && (!c.model || /^[\w][\w.:/-]{0,199}$/.test(c.model)));
}
// Only personal workspace exports are portable. Sample data stays on this PC.
export function validateBackup(v) {
  fields(v, ["config", "real"]);
  config(v.config, true);
  const d = v.real;
  fields(d, [
    "jobs",
    "people",
    "history",
    "target",
    "profile",
    "resume",
    "drafts",
    "answers",
    "autoSubmit",
    "linkedin",
    "file",
    "stories",
    "standing",
    "resumes",
  ]);
  if (d.linkedin !== undefined) check(text(d.linkedin));
  if (d.file) check(uuid.test(d.file));
  if (d.autoSubmit !== undefined) check(typeof d.autoSubmit === "boolean");
  if (d.answers !== undefined) {
    check(Array.isArray(d.answers) && d.answers.length <= 5000);
    for (const a of d.answers) {
      fields(a, ["question", "answer", "company"]);
      check([a.question, a.answer, a.company].every(text));
    }
  }
  check([d.target, d.profile, d.resume].every(text));
  if (d.standing !== undefined) {
    fields(
      d.standing,
      standing.map((x) => x.key),
    );
    for (const { key, options } of standing) {
      const value = d.standing[key] ?? "";
      check(text(value) && value.length <= 500);
      check(!value || !options || options.includes(value));
    }
  }
  const ids = new Set();
  if (d.stories !== undefined) {
    check(Array.isArray(d.stories) && d.stories.length <= 5000);
    for (const x of d.stories) {
      fields(x, ["id", "date", "title", "text", "lesson", "use"]);
      check([x.title, x.text, x.lesson].every(text));
      check(typeof x.use === "boolean" && date(x.date));
      check(text(x.id) && uuid.test(x.id) && !ids.has(x.id));
      ids.add(x.id);
    }
  }
  if (d.resumes !== undefined) {
    check(Array.isArray(d.resumes) && d.resumes.length <= 1000);
    for (const x of d.resumes) {
      fields(x, ["id", "date", "name", "text"]);
      check([x.name, x.text].every(text) && date(x.date));
      check(text(x.id) && uuid.test(x.id) && !ids.has(x.id));
      ids.add(x.id);
    }
  }
  for (const key of ["jobs", "people", "history"]) {
    check(Array.isArray(d[key]) && d[key].length <= 20000);
    for (const x of d[key]) {
      check(
        object(x) &&
          text(x.id) &&
          uuid.test(x.id) &&
          !ids.has(x.id) &&
          date(x.date),
      );
      ids.add(x.id);
      if (key === "history") session(x);
      else {
        fields(x, [
          "id",
          "date",
          "name",
          "company",
          "status",
          "due",
          "channel",
          "notes",
          "next",
          "reached",
          "log",
          ...(key === "jobs"
            ? [
                "location",
                "pay",
                "opened",
                "simplify",
                "run",
                "runUrl",
                "via",
                "sent",
                "resume",
              ]
            : ["job", "draft"]),
        ]);
        const { log = [], sent: form, ...rest } = x;
        if (form !== undefined) sent(form);
        check(
          Object.values(rest).every(text) && text(x.name) && text(x.company),
        );
        check(Array.isArray(log) && log.length <= 1000);
        for (const entry of log) {
          fields(entry, ["at", "status", "note", "done"]);
          check(date(entry.at) && Object.values(entry).every(text));
        }
        check(!x.opened || date(x.opened));
        check(!x.job || uuid.test(x.job));
        check(!x.resume || uuid.test(x.resume));
        check(!x.via || ways.includes(x.via));
        check(x.due === "" || date(x.due));
        check((key === "jobs" ? stages : contacts).includes(x.status));
        if (x.reached !== undefined) check(stages.includes(x.reached));
      }
    }
  }
  if (d.drafts !== undefined) {
    check(object(d.drafts));
    for (const [name, value] of Object.entries(d.drafts)) {
      check(text(value));
      const parts = name.split(":");
      if (parts[0] === "record") {
        check(
          parts.length === 4 &&
            ["jobs", "people"].includes(parts[1]) &&
            (parts[2] === "new" || uuid.test(parts[2])) &&
            [
              "name",
              "company",
              "date",
              "due",
              "channel",
              "status",
              "notes",
              "next",
              "location",
              "pay",
              "job",
              "draft",
              "via",
              "resume",
            ].includes(parts[3]) &&
            (parts[3] !== "via" ||
              (parts[1] === "jobs" && ["", ...ways].includes(value))) &&
            (!["job", "resume"].includes(parts[3]) ||
              value === "" ||
              uuid.test(value)),
        );
      } else
        check(
          /^(profile:(target|resume|profile|linkedin)|tool:[0-8])$/.test(
            name,
          ) ||
            (/^(role:[0-8]|version:0)$/.test(name) &&
              (value === "" || uuid.test(value))) ||
            (parts.length === 3 &&
              parts[0] === "resume" &&
              (parts[1] === "new" || uuid.test(parts[1])) &&
              (["name", "text"].includes(parts[2]) ||
                (parts[2] === "job" && (value === "" || uuid.test(value))))) ||
            (parts.length === 2 &&
              parts[0] === "reply" &&
              uuid.test(parts[1])) ||
            (parts.length === 3 &&
              parts[0] === "story" &&
              (parts[1] === "new" || uuid.test(parts[1])) &&
              ["title", "text", "lesson"].includes(parts[2])),
        );
    }
  }
}
function sent(v) {
  fields(v, [
    ...["at", "confirmed", "answers", "agreed", "steps", "resume"],
    ...["shots", "version"],
  ]);
  check(
    v.shots === undefined ||
      (Number.isInteger(v.shots) && v.shots > 0 && v.shots <= 16),
  );
  check(date(v.at) && typeof v.confirmed === "boolean" && text(v.resume));
  check(text(v.version ?? ""));
  check(Array.isArray(v.answers) && v.answers.length <= 2000);
  for (const a of v.answers) {
    fields(a, ["question", "answer", "source"]);
    check([a.question, a.answer, a.source].every(text));
  }
  for (const list of [v.agreed, v.steps])
    check(Array.isArray(list) && list.length <= 1000 && list.every(text));
}
function session(s) {
  fields(s, [
    "id",
    "index",
    "date",
    "title",
    "error",
    "config",
    "messages",
    "restored",
    "job",
    "person",
    "story",
    "decisions",
    "usage",
    "next",
    "resume",
    "schedule",
  ]);
  check(text(s.next ?? ""));
  if (s.usage !== undefined) {
    const names = ["calls", "input", "output", "cost"];
    fields(s.usage, names);
    check(names.every((k) => Number.isFinite(s.usage[k]) && s.usage[k] >= 0));
  }
  for (const id of [s.job, s.person, s.story, s.resume, s.schedule])
    check(id === undefined || uuid.test(id));
  if (s.decisions !== undefined) {
    check(object(s.decisions));
    for (const [name, value] of Object.entries(s.decisions))
      check(
        /^\d+\.\d+$/.test(name) && ["accepted", "dismissed"].includes(value),
      );
  }
  if (s.restored !== undefined) check(typeof s.restored === "boolean");
  config(s.config, true);
  check(
    Number.isInteger(s.index) &&
      agents[s.index] &&
      text(s.title) &&
      text(s.error ?? ""),
  );
  check(
    Array.isArray(s.messages) &&
      s.messages.length >= 2 &&
      s.messages.length <= 501,
  );
  s.messages.forEach((m, i) => {
    fields(m, ["role", "content"]);
    check(
      text(m.content) &&
        m.role === (i === 0 ? "system" : i % 2 ? "user" : "assistant"),
    );
  });
  const context = JSON.parse(s.messages[1].content);
  fields(context, ["target", "role", "input", "resume"]);
  check(
    text(context.input) && text(context.target) && text(context.resume ?? ""),
  );
  if (context.role !== undefined) {
    fields(context.role, ["company", "title", "description"]);
    check(Object.values(context.role).every(text));
  }
  // Imported chats must use the app's current trusted coaching instructions.
  s.messages[0] = prompt(s.index, "", null, {})[0];
}
