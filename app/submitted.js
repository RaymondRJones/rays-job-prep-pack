// Opening a job to apply, and asking whether it was submitted.
import { day } from "./data.js";
import { onSimplify } from "./records.js";
import { on } from "./actions.js";
import { $, btn, dialog, esc, field, link } from "./dom.js";
import { hide, modal, problem } from "./messages.js";
import { render } from "./shell.js";
import { data, save } from "./state.js";

export function createSubmitted({ applying, change, edit, keep, rates }) {
  // Only the person applying knows whether the form went through.
  function askSubmitted(x) {
    modal(
      "Did you submit to " + x.company + "?",
      `<p>${esc(x.name)}. RayJobPrep cannot see what happens in Chrome. Answer once the employer confirms.</p>` +
        field(
          "Submitted on",
          "date",
          day(),
          "date",
          `required max="${day()}"`,
        ) +
        rates.field({ ...x, date: day() }) +
        (x.due > day()
          ? ""
          : '<label class="check"><input type="checkbox" name="follow" checked>Remind me to follow up in a week</label>'),
      (v) => {
        dialog.close();
        change(
          [x],
          () => ({
            status: "Applied",
            date: v.date,
            via: v.via,
            ...(v.follow ? { due: day(7), next: "Follow up" } : {}),
          }),
          x.company + " moved to Applied",
        );
      },
      "Yes, submitted",
      btn("dismiss-role:" + x.id, "Not applying", "", "danger") +
        '<span class="spacer"></span>' +
        btn("close", "Not yet"),
    );
  }
  async function openLink(k, id, chrome) {
    const value = id
      ? data[k].find((x) => x.id === id).channel
      : $("dialog [name=channel]").value;
    let role = id && data[k].find((x) => x.id === id);
    // Save first, so the role is not lost while its form is open in Chrome.
    if (chrome && !id && link(k, value)) {
      const form = $("dialog form");
      if (!form.reportValidity()) return;
      role = keep(k, form.dataset.draft.split(":")[2]);
      save();
      render();
      edit(k, role.id);
    }
    const result = await api.open(
      link(k, value) || value,
      chrome ? "chrome" : "default",
    );
    if (!result) problem("Enter a full link that starts with https://");
    else if (result !== true)
      problem(
        chrome
          ? "Couldn’t open Google Chrome. Copy the job link into the Chrome profile with Simplify Copilot."
          : "Couldn’t open your browser. Copy the link into your browser.",
      );
    else if (chrome) {
      role.opened = day();
      save();
      if (dialog.open) dialog.close();
      render();
      askSubmitted(role);
    }
  }
  on({
    submitted(k) {
      askSubmitted(data.jobs.find((x) => x.id === k));
    },
    apply(k, id) {
      let job = id && data.jobs.find((x) => x.id === id);
      if (!job) {
        const form = $("dialog form");
        if (!form.reportValidity()) return;
        if (!link(k, form.elements.channel.value))
          return problem("Enter a full link that starts with https://");
        hide();
        job = keep(k, form.dataset.draft.split(":")[2]);
        save();
        render();
        // The record exists now, so a later save must not add it again.
        edit("jobs", job.id);
      }
      // Simplify's own pages are for the person, not for automation.
      if (onSimplify(job.channel)) return openLink(k, job.id, true);
      applying.begin({ ...job, url: link(k, job.channel) });
    },
    applySetup() {
      applying.setup();
    },
    applyFill() {
      applying.fillOnly();
    },
    applyDone() {
      applying.done();
    },
    applySkip() {
      applying.skip();
    },
    answers() {
      applying.manage();
    },
    simplify: (k, id) => openLink(k, id, true),
    open: (k, id) => openLink(k, id),
  });
  return {
    everyday: (id) => openLink("jobs", id, true),
    asked: (id) => askSubmitted(data.jobs.find((x) => x.id === id)),
  };
}
