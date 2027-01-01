// Writing to people and marking messages as sent.
import { day } from "./data.js";
import {
  closed,
  company as sameName,
  isAbout,
  logged,
  shared,
  unsent,
} from "./records.js";
import { on } from "./actions.js";
import { $, dialog, field } from "./dom.js";
import { shownRecord } from "./filters.js";
import { modal, problem, toast } from "./messages.js";
import { data, drafts, session } from "./state.js";

export function createOutreach({ change, edit, show, write }) {
  function askSent(x) {
    modal(
      "Mark as sent to " + x.name + "?",
      "<p>The message moves from the draft to the contact history.</p>" +
        '<div class="pair">' +
        field("Sent on", "date", day(), "date", `required max="${day()}"`) +
        field(
          "Follow up on (optional)",
          "due",
          x.due > day() ? x.due : day(7),
          "date",
        ) +
        "</div>",
      (v) => {
        dialog.close();
        change(
          [x],
          () => ({
            date: v.date,
            due: v.due,
            next: v.due ? x.next || "Follow up" : "",
            // A first message changes the status, which records the text too.
            ...(x.status === "Draft"
              ? { status: "Sent" }
              : {
                  ...logged(x, { at: v.date, note: x.draft.trim() }),
                  draft: "",
                }),
          }),
          "Marked as sent to " + x.name,
        );
      },
      "Mark as sent",
    );
  }
  on({
    "mark-sent"() {
      if (unsent(shownRecord())) askSent(shownRecord());
      else {
        problem("Write the message first.");
        $("[data-message]").focus();
      }
    },
    async "copy-message"() {
      await navigator.clipboard.writeText($("[data-message]").value);
      toast("Message copied");
    },
    write(k) {
      write(data.people.find((x) => x.id === k));
    },
    reach() {
      const { role } = shared(session),
        job = data.jobs.find((x) => x.id === session.job);
      // Someone linked to this role first, then anyone at the company.
      const there = data.people.filter(
        (x) =>
          !closed.includes(x.status) &&
          sameName(x.company) === sameName(role.company),
      );
      const person = there.find((x) => job && x.job === job.id) ?? there[0];
      if (person) write(person);
      else {
        edit("people", undefined, {
          company: role.company,
          job: job?.id ?? "",
          status: "Draft",
        });
        toast(
          "Add who you are writing to. Then choose Draft with AI and it will use this research.",
          [],
          9000,
        );
      }
    },
    log(k) {
      const draft = session.messages[k].content;
      const person = data.people.find((x) => isAbout(session, "people", x));
      const unfinished = Object.keys(drafts()).some((name) =>
        name.startsWith("record:people:new:"),
      );
      if (person) {
        show("people", person.id);
        change([person], () => ({ draft }), "Saved as a draft. Edit it here.");
      } else if (unfinished) {
        edit("people");
        problem("Save or discard this contact first. Then save the message.");
      } else edit("people", undefined, { draft, status: "Draft" });
    },
  });
}
