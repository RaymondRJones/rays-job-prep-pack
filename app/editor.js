// The panel that adds or edits an application or a contact.
import { day } from "./data.js";
import { closed, duplicateOf, isAbout, sends, update } from "./records.js";
import { on } from "./actions.js";
import {
  $,
  ago,
  area,
  btn,
  dialog,
  esc,
  field,
  link,
  select,
  uuid,
} from "./dom.js";
import { soon, statuses } from "./filters.js";
import { modal } from "./messages.js";
import { commit } from "./shell.js";
import {
  data,
  draftName,
  drafts,
  dropDrafts,
  filter,
  keepDraft,
  save,
} from "./state.js";

export function createEditor({ rates, sessionRow, show, start, write }) {
  function about(k, x) {
    const list = data.history.filter((s) => isAbout(s, k, x)).slice(0, 3);
    return list.length
      ? `<section class="about"><h3>AI sessions</h3>${list.map(sessionRow).join("")}</section>`
      : "";
  }
  function edit(k, id, fresh = {}) {
    const jobs = k === "jobs",
      record = data[k].find((r) => r.id === id),
      draft = `record:${k}:${id || "new"}:`,
      kept = Object.keys(drafts()).filter((name) => name.startsWith(draft)),
      x = { ...record };
    for (const name of kept) x[name.slice(draft.length)] = drafts()[name];
    for (const [name, text] of Object.entries(fresh))
      x[name] = [name === "notes" && x.notes, text]
        .filter(Boolean)
        .join("\n\n");
    modal(
      record
        ? record.name + " · " + record.company
        : "Add " + (jobs ? "application" : "contact"),
      '<div class="pair">' +
        field(
          jobs ? "Role" : "Contact name",
          "name",
          x.name,
          "text",
          (id ? "" : "autofocus ") + 'required pattern=".*\\S.*"',
        ) +
        field(
          "Company",
          "company",
          x.company,
          "text",
          'required pattern=".*\\S.*"',
        ) +
        "</div>" +
        '<div id="copies"></div>' +
        (jobs
          ? '<div class="pair">' +
            field("Location", "location", x.location) +
            field("Pay", "pay", x.pay) +
            "</div>"
          : `<label>Application (optional)<select name="job"><option value="">None</option>${data.jobs.map((j) => `<option value="${j.id}" ${x.job === j.id ? "selected" : ""}>${esc(j.name + " · " + j.company)}</option>`).join("")}</select></label>`) +
        '<div class="pair">' +
        select(
          "Status",
          "status",
          statuses(k),
          x.status ||
            (statuses(k).includes(filter) ? filter : jobs ? "Saved" : "Sent"),
        ) +
        field(
          jobs ? "Applied or saved on" : "Sent or drafted on",
          "date",
          x.date || day(),
          "date",
          "required",
        ) +
        "</div>" +
        (jobs ? rates.field(x) : "") +
        (jobs && data.resumes?.length
          ? `<label>Resume version<select name="resume"><option value="">Main resume</option>${data.resumes.map((v) => `<option value="${v.id}" ${x.resume === v.id ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</select></label>`
          : "") +
        '<div class="pair">' +
        field("Next step", "next", x.next) +
        field("Next step date", "due", x.due, "date") +
        '<div class="soon-dates">' +
        Object.keys(soon)
          .map((name) => btn("soon:" + name, name, "", "link"))
          .join("") +
        "</div></div>" +
        '<div class="with">' +
        field(
          jobs ? "Job link (optional)" : "Channel or contact details",
          "channel",
          x.channel,
        ) +
        (jobs ? btn("open:jobs", "Open", "external-link") : "") +
        "</div>" +
        (jobs
          ? `<div class="simplify">${btn("apply:jobs", "Apply with Simplify", "sparkles")}<p>Saves this role, fills in the application and asks you to approve the answers. ${btn("simplify:jobs", "Open in my everyday Chrome instead", "", "link")}</p></div>`
          : "") +
        (record ? about(k, record) : "") +
        area(jobs ? "Job description and notes" : "Notes", "notes", x.notes) +
        (jobs ? "" : area("Message draft", "draft", x.draft)),
      () => {
        keep(k, id);
        commit();
      },
      "Save",
      id
        ? btn("delete:" + k + ":" + id, "Delete", "trash", "danger") +
            '<span class="spacer"></span>' +
            btn(
              "prep:" + k + ":" + id,
              jobs ? "Save & research company" : "Save & draft message",
              "sparkles",
            )
        : "",
    );
    dialog.className = "sheet";
    dialog
      .querySelector("h2")
      .insertAdjacentHTML(
        "afterend",
        `<div id="edited" ${kept.length ? "" : "hidden"}>Unsaved edits${btn(`discard:${k}:${id || ""}`, "Discard", "", "link")}</div>`,
      );
    if (id) dialog.querySelector(".body").focus();
    const form = dialog.querySelector("form");
    form.id = "record";
    form.dataset.draft = draft;
    const { status, date } = form.elements;
    const prepare = dialog.querySelector('[data-do^="prep:jobs"]');
    // Simplify only helps before an application is sent.
    const apply = () => {
      if (jobs) $(".simplify").hidden = status.value !== "Saved";
      if (prepare) prepare.hidden = closed.includes(status.value);
      rates.refresh(form);
    };
    const warn = () => {
      const value = (name) => form.elements[name].value;
      const other = duplicateOf(
        {
          id,
          name: value("name"),
          company: value("company"),
          channel: value("channel"),
        },
        data.jobs,
      );
      $("#copies").innerHTML = other
        ? `<div class="notice warn">You may already have this: ${esc(other.name)} at ${esc(other.company)}, ${esc(other.status.toLowerCase())} ${ago(other.date)}.${btn("other:" + other.id, "View")}</div>`
        : "";
    };
    if (jobs) {
      for (const name of ["name", "company", "channel"])
        form.elements[name].addEventListener("input", warn);
      warn();
    }
    const [first, dated] = [record?.status, record?.date];
    status.onchange = () => {
      // Suggest today once it is sent, unless the date was already edited.
      if (id && [dated, day()].includes(date.value)) {
        date.value = sends(first, status.value) ? day() : dated;
        if (date.value !== dated || drafts()[draft + "date"])
          keepDraft(draft + "date", date.value);
      }
      apply();
    };
    apply();
  }
  // Save the open form and return the stored record.
  function keep(k, id) {
    const form = dialog.querySelector("form");
    const v = Object.fromEntries(new FormData(form));
    v.channel = link(k, v.channel) || v.channel;
    let x = data[k].find((r) => r.id === id);
    if (x) update(x, v);
    else data[k].unshift((x = update({ id: uuid() }, v)));
    dropDrafts(form.dataset.draft);
    return x;
  }
  on({
    other(k) {
      dialog.close();
      show("jobs", k);
    },
    contact(k) {
      const { company } = data.jobs.find((x) => x.id === k);
      edit("people", undefined, { company, job: k, status: "Draft" });
    },
    soon(k) {
      const el = $("dialog [name=due]");
      el.value = soon[k]();
      keepDraft(draftName(el), el.value);
    },
    edit(k, id) {
      edit(k, id);
    },
    discard(k, id) {
      dropDrafts(`record:${k}:${id || "new"}:`);
      save();
      edit(k, id);
    },
    prep(k, id) {
      const form = $("dialog form");
      if (!form.reportValidity()) return;
      const x = keep(k, id);
      commit();
      if (k === "jobs") start(7, id);
      else write(x);
    },
  });
  return { edit, keep };
}
