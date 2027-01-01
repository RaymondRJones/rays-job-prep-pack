// Resume versions: named copies of the resume for some roles. The main resume
// stays in Profile, and every role without a version uses it.
import { day, version } from "./data.js";
import { compareLines } from "./records.js";
import { on, onSubmit } from "./actions.js";
import { $, ago, btn, esc, heading, icon, uuid, words } from "./dom.js";
import { problem, toast } from "./messages.js";
import { go, render, undoable } from "./shell.js";
import {
  data,
  drafts,
  dropDrafts,
  keepDraft,
  save,
  set,
  shown,
} from "./state.js";

const plural = (n, one) => n + " " + one + (n === 1 ? "" : "s");

export function createResumes() {
  const list = () => data.resumes ?? [];
  const roles = (x) => data.jobs.filter((j) => j.resume === x.id);

  function page() {
    const open = version(data, shown);
    if (open || shown === "new") return editor(open);
    const main = words(data.resume);
    return (
      heading(
        "Resume versions",
        "Keep a version for each kind of role. AI tools use the one you choose for a role.",
        btn("version-new", "New version", "plus", "primary"),
        btn("nav:Profile", "Profile", "arrow-left", "link"),
      ) +
      `<section class="section"><button type="button" class="item" data-do="nav:Profile">${icon("file-text")}<span><b>Main resume</b><p>Used for every role without its own version</p></span><small>${main ? plural(main, "word") : "Empty"}</small></button>${list()
        .map((x) => {
          const n = roles(x).length;
          return `<button type="button" class="item" data-do="version:${x.id}">${icon("file-text")}<span><b>${esc(x.name)}</b><p>${n ? "Used for " + plural(n, "role") : "Not used for a role yet"}</p></span><small>${plural(words(x.text), "word")} · ${ago(x.date)}</small></button>`;
        })
        .join(
          "",
        )}${drafts()["resume:new:text"] === undefined ? "" : `<button type="button" class="item" data-do="version:new">${icon("pencil")}<span><b>${esc(drafts()["resume:new:name"]?.trim() || "New version")}</b><p>Not saved yet</p></span></button>`}</section>`
    );
  }
  // What a version changes, line by line. The rest is only counted.
  function changes(text) {
    if (!data.resume.trim()) return "<p>Your main resume is empty.</p>";
    const lines = compareLines(data.resume, text);
    if (lines.every(([kind]) => !kind))
      return "<p>The same as your main resume so far.</p>";
    let same = 0;
    const rest = () => {
      const n = same;
      same = 0;
      return n ? `<p class="hint">${plural(n, "line")} unchanged</p>` : "";
    };
    return (
      lines
        .map(([kind, line]) => {
          if (!kind) return (same++, "");
          const text =
            kind === "edit"
              ? line
                  .map(([k, part]) =>
                    k ? `<${k}>${esc(part)}</${k}>` : esc(part),
                  )
                  .join(" ")
              : `<${kind}>${esc(line)}</${kind}>`;
          return rest() + `<p class="diff">${text}</p>`;
        })
        .join("") + rest()
    );
  }
  function editor(x) {
    const id = x?.id ?? "new",
      draft = `resume:${id}:`,
      value = (name) => drafts()[draft + name] ?? x?.[name] ?? "",
      edited = Object.keys(drafts()).some((name) => name.startsWith(draft)),
      used = x ? roles(x) : [],
      others = data.jobs.filter((j) => j.resume !== id);
    return (
      heading(
        x?.name ?? "New version",
        x
          ? `Changed ${ago(x.date).toLowerCase()}`
          : "Starts as a copy. Your main resume stays as it is.",
        x ? btn("version-delete", "Delete", "trash", "danger") : "",
        btn("nav:Resumes", "All versions", "arrow-left", "link"),
      ) +
      `<div class="split story"><form id="version" class="stack" data-id="${id}">
 <div id="version-edited" class="notice" ${x && edited ? "" : "hidden"}>Unsaved edits${btn("version-discard", "Discard")}</div>
 <label>Name<input name="name" value="${esc(value("name"))}" maxlength="100" required pattern=".*\\S.*" placeholder="For example, Platform roles"></label>
 <label>Resume text<textarea name="text" required>${esc(value("text"))}</textarea></label>
 <p class="hint">AI tools and drafted answers use this text. The file attached to an application still comes from Simplify, or from you, so add a matching one there.</p>
 <footer>${x ? btn("version-copy", "Duplicate", "copy") + btn("version-main", "Use as main resume", "file-check") : btn("version-discard", "Cancel")}<button class="primary">Save</button></footer></form>
 <section><h2>Compared with your main resume</h2><div id="version-changes">${changes(value("text"))}</div>${
   x
     ? `<h2>Used for</h2>${used.map((j) => `<button type="button" class="item" data-do="show:jobs:${j.id}">${icon("briefcase-business")}<span><b>${esc(j.name)}</b><p>${esc(j.company)}</p></span></button>`).join("") || "<p>No role yet.</p>"}${others.length ? `<label>Use it for another role<select id="version-role"><option value="">Choose a role</option>${others.map((j) => `<option value="${j.id}">${esc(j.name + " · " + j.company)}</option>`).join("")}</select></label>` : ""}`
     : ""
 }</section></div>`
    );
  }
  function open(id) {
    go("Resumes");
    set({ shown: id });
    render();
  }
  // Starts a version from some text. A role it is made for gets it once saved.
  function begin(name, text, job = "") {
    if (!text.trim()) return problem("Save your resume in Profile first.");
    const store = data,
      names = ["name", "text", "job"].map((name) => "resume:new:" + name),
      before = names.map((name) => drafts()[name]);
    Object.assign(drafts(), {
      "resume:new:name": name,
      "resume:new:text": text,
      "resume:new:job": job,
    });
    save();
    open("new");
    $("#version [name=name]").select();
    if (before[1] !== undefined && before[1] !== data.resume)
      toast(
        "Replaced the unfinished version from before",
        undoable(() =>
          names.forEach((name, i) => (store.drafts[name] = before[i] ?? "")),
        ),
      );
  }
  // Puts everything back that one change touched.
  function restoring() {
    const store = data,
      { resumes, resume, file } = store,
      was = (resumes ?? []).map((x) => ({ ...x })),
      used = store.jobs.map((j) => [j, j.resume]);
    return undoable(() => {
      Object.assign(store, { resume, resumes: was });
      if (file !== undefined) store.file = file;
      for (const [j, id] of used)
        if (id === undefined) delete j.resume;
        else j.resume = id;
    });
  }
  let timer;
  document.addEventListener("input", (e) => {
    if (e.target.form?.id !== "version") return;
    if (e.target.form.dataset.id !== "new") $("#version-edited").hidden = false;
    if (e.target.name !== "text") return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const text = $("#version [name=text]")?.value;
      if (text !== undefined) $("#version-changes").innerHTML = changes(text);
    }, 300);
  });
  document.addEventListener("change", (e) => {
    if (e.target.id !== "version-role") return;
    const job = data.jobs.find((j) => j.id === e.target.value);
    if (!job) return;
    const back = restoring();
    job.resume = shown;
    save();
    render();
    toast(job.company + " uses this version", back);
  });
  onSubmit({
    version(v, form) {
      if (!v.text.trim()) return problem("Write the resume text first.");
      const id = form.dataset.id;
      let x = version(data, id);
      if (!x) (data.resumes ??= []).push((x = { id: uuid() }));
      Object.assign(x, { name: v.name.trim(), text: v.text, date: day() });
      const job = data.jobs.find((j) => j.id === drafts()["resume:new:job"]);
      if (id === "new" && job) job.resume = x.id;
      // The resume checker would bring the old text back.
      if (drafts()["version:0"] === x.id) delete drafts()["tool:0"];
      dropDrafts(`resume:${id}:`);
      save();
      set({ shown: x.id });
      render();
      toast(
        id === "new" && job
          ? `Saved. ${job.company} uses this version`
          : "Version saved",
      );
    },
  });
  on({
    version: open,
    "version-new": () => begin("", data.resume),
    "version-for"(id) {
      const job = data.jobs.find((j) => j.id === id);
      begin(job.company + ", " + job.name, data.resume, id);
    },
    "version-copy"() {
      const x = version(data, shown);
      begin(x.name + " copy", drafts()[`resume:${x.id}:text`] ?? x.text);
    },
    "version-discard"() {
      const { id } = $("#version").dataset;
      dropDrafts(`resume:${id}:`);
      save();
      if (id === "new") go("Resumes");
      else render();
    },
    "version-delete"() {
      const x = version(data, shown),
        back = restoring();
      data.resumes = list().filter((v) => v !== x);
      for (const j of roles(x)) j.resume = "";
      save();
      go("Resumes");
      toast(`${x.name} deleted. Its roles use your main resume`, back);
    },
    "version-main"() {
      const x = version(data, shown);
      if (drafts()[`resume:${x.id}:text`] !== undefined)
        return problem("Save or discard your edits first.");
      const back = restoring(),
        before = data.resume,
        used = roles(x);
      data.resume = x.text;
      // The imported PDF shows the old text.
      if (data.file) data.file = "";
      for (const j of used) j.resume = "";
      if (before.trim())
        data.resumes = list().map((v) =>
          v === x
            ? {
                id: uuid(),
                name: "Main resume before",
                text: before,
                date: day(),
              }
            : v,
        );
      else data.resumes = list().filter((v) => v !== x);
      for (const name of ["profile:resume", "tool:0"]) delete drafts()[name];
      save();
      go("Resumes");
      toast(x.name + " is your main resume now. The old one was kept", back);
    },
  });
  return { page };
}
