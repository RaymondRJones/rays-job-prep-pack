// What was sent with an application: every answer, what was agreed to, the
// sites Claude worked on and the resume saved at that time.
import { day, resumeFor, version } from "./data.js";
import { applied } from "./records.js";

// Screenshots side by side, each almost as wide as the space there is.
export const gallery = (images) =>
  `<div class="shots" tabindex="0" role="group" aria-label="Screenshots from Chrome">${images.map((src, i) => `<figure><img src="${src}" alt="The page in Chrome, ${i + 1} of ${images.length}"><figcaption>${i + 1} of ${images.length}</figcaption></figure>`).join("")}</div>`;

// Kept before sending, so it is there even when nothing confirms it.
export function keepSent(job, data, { answers, agreed = [], steps = [] }) {
  const used = version(data, job.resume);
  job.sent = {
    ...{ at: day(), confirmed: false, answers, agreed, steps },
    resume: resumeFor(data, job) ?? "",
    ...(used ? { version: used.name } : {}),
  };
}

export function createSent(ui) {
  const { esc, btn, ago, modal } = ui;
  const note = ({ at, confirmed }) =>
    confirmed
      ? `The employer's page confirmed it · ${ago(at)}`
      : `Filled in by RayJobPrep · ${ago(at)}. Anything changed in Chrome afterwards is not shown.`;
  function summary(x) {
    if (!x.sent || !applied(x)) return "";
    const n = x.sent.answers.length;
    const shots = x.sent.shots;
    return `<p>${n} ${n === 1 ? "answer" : "answers"}${shots ? `, ${shots} ${shots === 1 ? "screenshot" : "screenshots"}` : ""}${x.sent.resume ? (x.sent.version ? ` and your resume version "${esc(x.sent.version)}"` : " and the resume you had saved") : ""}.</p><p class="hint">${esc(note(x.sent))}</p>`;
  }
  const names = (list) =>
    `<ul class="names">${list.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  function open(x) {
    const { answers, agreed, steps, resume, shots, version } = x.sent;
    modal(
      "Sent to " + x.company,
      `<p>${esc(x.name)}. ${esc(note(x.sent))}</p>` +
        (shots
          ? `<h3>What Chrome showed</h3><div id="sent-shots"><p class="hint">Opening the screenshots</p></div><h3>Every answer</h3>`
          : "") +
        `<dl class="facts sent-answers">${answers.map((a) => `<div><dt>${esc(a.question)}</dt><dd>${esc(a.answer) || "Empty"}<small>${esc(a.source)}</small></dd></div>`).join("")}</dl>` +
        (agreed.length ? `<h3>Agreed for you</h3>${names(agreed)}` : "") +
        (steps.length
          ? `<details><summary>What Claude did (${steps.length})</summary>${names(steps)}</details>`
          : "") +
        (resume
          ? `<details><summary>${version ? "Your resume version at the time: " + esc(version) : "Your saved resume at the time"}</summary><p class="hint">The attached file comes from Simplify or the form, and can differ.</p><div class="notes">${esc(resume)}</div></details>`
          : ""),
    );
    if (shots)
      api
        .loadShots(x.id)
        .catch(() => [])
        .then((images) => {
          const el = document.querySelector("#sent-shots");
          if (el)
            el.innerHTML = images.length
              ? gallery(images)
              : '<p class="hint">The screenshots are not on this computer. Backups do not include them.</p>';
        });
  }
  return {
    summary,
    button: (x) => btn("sent:" + x.id, "View", "", "link"),
    actions: { sent: (id) => open(ui.data().jobs.find((x) => x.id === id)) },
  };
}
