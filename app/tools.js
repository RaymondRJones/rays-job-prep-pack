// The AI tools page, and starting a tool from a record.
import { agents, day, prompt, resumeFor, version, webTools } from "./data.js";
import { company as sameName, shared } from "./records.js";
import { on, onSubmit } from "./actions.js";
import {
  $,
  area,
  btn,
  date,
  esc,
  field,
  heading,
  icon,
  uuid,
  words,
} from "./dom.js";
import { problem, toast } from "./messages.js";
import { facts } from "./research.js";
import { go, render, undoable } from "./shell.js";
import {
  agent,
  agentName,
  data,
  drafts,
  save,
  session,
  set,
  state,
} from "./state.js";

export function createTools({
  configure,
  generate,
  keepFile,
  linkedinHelp,
  paper,
  profileFields,
  sessionRow,
  unsavedProfile,
  upload,
  usage,
  voice,
}) {
  const toolGroups = [
    ["Find and choose roles", [8, 6, 7]],
    ["Your profile", [0, 1]],
    ["Interviews and applications", [2, 9]],
    ["Outreach", [3]],
  ];
  function toolList() {
    return toolGroups
      .map(
        ([title, list]) =>
          `<section><h2>${title}</h2>${list
            .map((i) => {
              const [name, glyph, text] = agents[i];
              return `<button type="button" class="item" data-do="agent:${i}">${icon(glyph)}<span><b>${name}</b><p>${text}</p></span>${icon("chevron-right")}</button>`;
            })
            .join(
              "",
            )}${list.includes(8) ? `<button type="button" class="item" data-do="nav:Apply">${icon("rocket")}<span><b>Apply with Simplify</b><p>Get your job matches and apply to the ones you pick.</p></span>${icon("chevron-right")}</button>` : ""}</section>`,
      )
      .join("");
  }
  // The newest research with an answer about a company.
  const researched = (name) =>
    data.history.find(
      (s) =>
        s.index === 7 &&
        s.messages[2] &&
        sameName(shared(s).role?.company ?? "") === sameName(name),
    );
  // Open a tool with a record already chosen.
  function start(tool, job, text) {
    set({ agent: tool });
    // Text about one company must not be sent with another.
    if (tool === 7 && drafts()["role:7"] !== job) delete drafts()["tool:7"];
    if (job) drafts()["role:" + tool] = job;
    else delete drafts()["role:" + tool];
    if (text !== undefined) drafts()["tool:" + tool] = text;
    save();
    go("AI tools");
  }
  function write(x) {
    const unfinished = drafts()["tool:3"],
      s = researched(x.company),
      known = s && facts(s.messages[2], x.company),
      text =
        x.name +
        " at " +
        x.company +
        "\n" +
        (x.notes || "") +
        (known
          ? `\n\nAbout ${x.company}, from AI research on ${date(s.date, { month: "long", day: "numeric", year: "numeric" })}:\n${known}`
          : "");
    start(3, data.jobs.some((j) => j.id === x.job) && x.job, text);
    if (unfinished?.trim() && unfinished !== text)
      toast(
        "Replaced the unfinished text from before",
        undoable(() => (drafts()["tool:3"] = unfinished)),
      );
  }
  function tools() {
    if (agent === null)
      return (
        heading(
          "AI tools",
          "Each session runs in your own AI agent.",
          btn("nav:Scheduled work", "Scheduled work", "calendar-clock"),
        ) +
        usage.line(state.config.provider) +
        setupNotice() +
        `<div class="split"><div class="goals">${toolList()}</div><section><div class="row"><h2>Recent sessions</h2>${data.history.length > 5 ? btn("nav:History", "View all", "", "link") : ""}</div>${data.history.slice(0, 5).map(sessionRow).join("") || "<p>Finished sessions appear here so you can pick them up again.</p>"}</section></div>`
      );
    const [title, , desc, label, action] = agents[agent];
    const role = drafts()["role:" + agent];
    return (
      heading(
        title,
        desc,
        "",
        btn("nav:AI tools", "All tools", "arrow-left", "link"),
      ) +
      setupNotice(agent === 0 || webTools.includes(agent)) +
      `<form id="run" class="stack source${agent === 8 ? " short" : ""}">
 ${agent === 8 ? (data.target ? "" : field("Target role", "target", "", "text", 'required placeholder="For example, Senior Backend Engineer"')) : `<label>${agent === 3 ? "Related application (optional)" : "Application"}<select name="role"><option value="">${agent > 5 ? "Choose a role" : "None, use my target role"}${agent < 6 && data.target ? ": " + esc(data.target) : ""}</option>${data.jobs.map((j) => `<option value="${j.id}" ${role === j.id ? "selected" : ""}>${esc(j.name + " · " + j.company)}</option>`).join("")}</select></label>`}
 ${agent === 0 && data.resumes?.length ? `<label>Resume version<select name="version"><option value="">Main resume</option>${data.resumes.map((x) => `<option value="${x.id}" ${x === checked() ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>` : ""}
 ${agent === 1 ? linkedinHelp() : ""}
 ${(agent < 2 ? paper : area)(label, "input", toolText(role), hints[agent])}
 ${agent < 2 ? upload("input", agent ? "LinkedIn PDF" : "resume") : ""}
 ${agent < 2 && !data[profileFields[agent + 1]] ? '<label class="check"><input type="checkbox" name="keep" checked>Save this to my profile for the other tools</label>' : ""}
 ${agent === 2 ? voice.option() : ""}
 ${sent(role)}
 <footer><button type="button" class="link" data-do="config">${icon("cpu")}<span id="modelName">${esc(agentName(state.config))}</span></button><button class="primary">${action}</button></footer></form>`
    );
  }
  // The version the resume checker is looking at.
  const checked = () => version(data, drafts()["version:0"]);
  function toolText(role) {
    const kept = drafts()["tool:" + agent];
    if (kept !== undefined) return kept;
    if (agent === 0) return checked()?.text ?? data.resume;
    if (agent === 1) return data.profile;
    if (agent === 7) return data.jobs.find((j) => j.id === role)?.notes ?? "";
    // Searches are repeated, so start from the last one.
    const last = agent === 8 && data.history.find((s) => s.index === 8);
    return last ? shared(last).input : "";
  }
  const hints = [
    "Paste your resume or import a file.",
    "Paste your headline, About section and experience.",
    "For example: behavioral questions about leading a migration",
    "Who are you writing to, and why them? A shared contact, a talk or a project helps.",
    "For example: 45 minute system design round with the platform team",
    "Paste the transcript of a mock system design interview.",
    "For example: is my Kubernetes experience enough?",
    "Paste the job posting, or leave this empty to research the company only.",
    "For example: remote in the US or hybrid in Austin, $150k or more, no agencies",
  ];
  // Exactly what leaves this computer, so nobody has to guess.
  function sent(id) {
    const job = data.jobs.find((j) => j.id === id);
    const who = job && job.name + " at " + job.company;
    const web = webTools.includes(agent);
    // Each item is the text, its mark, and an optional way to fix it.
    const items = [
      [
        agent === 7
          ? "The text above. It may include your own notes, so remove anything private"
          : "The text above",
        "check",
      ],
      ...(web
        ? [
            agent === 7
              ? job
                ? [who, "check"]
                : ["No role chosen yet", "missing"]
              : [
                  "Target role" + (data.target ? ": " + data.target : ""),
                  "check",
                ],
            ["Your agent searches the web with this", "search"],
            ["Not sent: your resume, LinkedIn text and contacts", "minus"],
          ]
        : []),
      ...(web
        ? []
        : [
            data.target
              ? ["Target role: " + data.target, "check"]
              : [
                  "No target role yet",
                  "missing",
                  btn("nav:Profile", "Add it", "", "link"),
                ],
            !job
              ? ["No application selected", "minus"]
              : job.notes?.trim()
                ? [
                    who + ", with " + words(job.notes) + " words of notes",
                    "check",
                  ]
                : [
                    who + " has no job description, so advice will be general",
                    "missing",
                    btn("edit:jobs:" + id, "Add it", "", "link"),
                  ],
          ]),
      ...(agent === 0 || agent === 5 || web
        ? []
        : [
            resumeFor(data, job)
              ? [
                  (version(data, job?.resume)
                    ? "Resume version " + version(data, job.resume).name
                    : "Saved resume") +
                    ", " +
                    words(resumeFor(data, job)) +
                    " words",
                  "check",
                ]
              : [
                  "No saved resume yet",
                  "missing",
                  btn("nav:Profile", "Add it", "", "link"),
                ],
          ]),
    ];
    return `<section class="sent"><h2>Sent to your agent when you start</h2><ul>${items.map(([text, mark, fix = ""]) => `<li class="${mark === "search" ? "minus" : mark}">${icon(mark === "missing" ? "circle-exclamation-point" : mark, 14)}<span>${esc(text)}</span>${fix}</li>`).join("")}</ul><details><summary>Instructions for this tool</summary><p>${esc(prompt(agent, "", null, data)[0].content)}</p></details></section>`;
  }
  // What is missing before the tools can give useful answers.
  function setup(own) {
    return !state.config.provider
      ? ["config", "Connect an AI agent to use the AI tools", "Connect agent"]
      : !data.resume && !own
        ? [
            "nav:Profile",
            "Add your resume so the AI tools can tailor their advice",
            "Add resume",
          ]
        : unsavedProfile()
          ? [
              "profile",
              "Your profile has unsaved changes. Tools use the last saved version",
              "Review changes",
            ]
          : [];
  }
  function setupNotice(own) {
    const [todo, text, label] = setup(own);
    return todo
      ? `<div class="notice">${text}.${btn(todo === "profile" ? "nav:Profile" : todo, label)}</div>`
      : "";
  }
  function check(id) {
    drafts()["version:0"] = id;
    delete drafts()["tool:0"];
    save();
    render();
  }
  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.name === "role" && el.form.id === "run") {
      if (agent === 7) {
        delete drafts()["tool:7"];
        el.form.elements.input.value = toolText(el.value);
      }
      // A role with its own version is checked with that one.
      const own = agent === 0 && data.jobs.find((j) => j.id === el.value);
      if (own && own.resume && version(data, own.resume) !== checked())
        return check(own.resume);
      $(".sent").outerHTML = sent(el.value);
    }
    if (el.name === "version" && el.form?.id === "run") check(el.value);
  });
  onSubmit({
    run(v) {
      if (!state.config.provider) return configure();
      if (!v.input.trim() && ![2, 4, 6, 7, 8].includes(agent))
        return problem("Add text before starting.");
      const job = data.jobs.find((j) => j.id === v.role);
      if (agent === 6 && !(job?.notes.trim() && resumeFor(data, job).trim()))
        return problem(
          !job
            ? "Choose the role to compare with."
            : !job.notes.trim()
              ? "Add the job description to this role first."
              : "Save your resume in Profile first.",
        );
      if (agent === 7 && !job)
        return problem("Choose the role whose company you want to research.");
      if (v.target?.trim()) {
        data.target = v.target.trim();
        delete drafts()["profile:target"];
      }
      // Messages started from a contact begin with "Name at Company".
      const person =
        agent === 3 &&
        data.people.find((x) =>
          v.input.startsWith(x.name + " at " + x.company + "\n"),
        );
      if (v.keep) {
        const name = profileFields[agent + 1];
        data[name] = v.input;
        if (name === "resume") keepFile();
        delete drafts()["profile:" + name];
      }
      set({
        session: {
          index: agent,
          id: uuid(),
          title: agents[agent][0] + (job ? " · " + job.company : ""),
          config: { ...state.config },
          date: day(),
          messages: prompt(agent, v.input, job, data),
          ...(job ? { job: job.id } : {}),
          ...(person ? { person: person.id } : {}),
          ...(agent === 0 && checked() ? { resume: checked().id } : {}),
        },
      });
      data.history.unshift(session);
      set({ page: "History", reviewing: "open" });
      delete drafts()["tool:" + agent];
      delete drafts()["role:" + agent];
      delete drafts()["version:" + agent];
      generate(session);
    },
  });
  on({
    compare(k) {
      start(6, k);
    },
    prepare(k, id) {
      start(7, id);
    },
    agent(k) {
      // Stories have a page of their own.
      if (k === "9") return go("Stories");
      set({ agent: Number(k) });
      go("AI tools");
    },
  });
  return { start, write, tools, setup };
}
