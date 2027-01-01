// Importing resumes and LinkedIn files, and showing the resume PDF.
import { linkedinUrl, readable, readFile } from "./resume.js";
import { $, btn, dialog, esc, icon, main, uuid, words } from "./dom.js";
import { problem, toast } from "./messages.js";
import { render } from "./shell.js";
import {
  agent,
  changed,
  data,
  demo,
  draftName,
  drafts,
  editing,
  keepDraft,
  newFile,
  page,
  resumeFile,
  session,
  set,
  state,
} from "./state.js";
import { showPdf } from "./viewer.js";

export function createDocuments({ product }) {
  if (state.real.file)
    api.loadResume().then(
      (file) => {
        set({ resumeFile: file });
        if (page === "Profile" || session) drawSheets();
      },
      () => {},
    );
  // Put the real PDF in place of the text version, where there is one.
  async function drawSheets() {
    const el = main.querySelector("[data-sheet]");
    const file =
      newFile ?? (resumeFile?.id === state.real.file ? resumeFile : null);
    if (!el || !file || demo()) return;
    const i = el.dataset.sheet,
      text = drafts()["profile:resume"] ?? data.resume;
    const marks = i ? product.marks(session, Number(i), changed) : [];
    try {
      const r = await showPdf(el, file, marks, text);
      if (r && !i && !r.same && el.isConnected)
        el.insertAdjacentHTML(
          "afterend",
          '<p class="hint">The saved text was edited since this PDF was added. AI tools use the text, so check Edit text.</p>',
        );
    } catch (e) {
      // The text version stays in place.
      console.warn(e);
    }
  }
  // Long text is shown as a page until someone wants to edit it.
  function paper(label, name, value, hint) {
    const shown = value.trim() && !editing.has(name);
    return `<div class="doc"><div class="row"><label for="text-${name}">${label}</label>${value.trim() ? btn("editText:" + name, shown ? "Edit text" : "Preview", shown ? "pencil" : "eye", "link") : ""}</div>${shown ? `<div class="desk" ${name === "resume" ? 'data-sheet=""' : ""} tabindex="0" role="region" aria-label="${label} preview"><div class="paper">${readable(value, esc)}</div></div>` : ""}<textarea id="text-${name}" name="${name}" placeholder="${esc(hint)}" ${shown ? "hidden" : ""}>${esc(value)}</textarea></div>`;
  }
  const linkedinHelp = () =>
    `<div class="steps">${btn("linkedin", "Open my LinkedIn in Chrome", "external-link")}<p>On your profile, choose <b>Resources</b> or <b>More</b>, then <b>Save to PDF</b>. Import that file here, or copy and paste the text.</p></div>`;
  function upload(into, name) {
    return `<label class="drop">${icon("upload")}<span><b>Import ${name}</b> or drop it here. PDF, DOCX, TXT or MD.</span><input ${into === "profile" ? "" : 'id="file"'} data-into="${into}" type="file" accept=".pdf,.docx,.txt,.md"></label>`;
  }
  const agentPage = () => (page === "AI tools" ? agent : null);
  // Store the PDF with the resume it belongs to, or forget it with the resume.
  function keepFile() {
    if (demo()) return;
    const file = data.resume.trim() ? newFile : { bytes: null };
    set({ newFile: null });
    if (!file) return;
    set({ resumeFile: file.bytes ? file : null });
    data.file = file.bytes ? file.id : "";
    api
      .saveResume(resumeFile)
      .catch(() => problem("The PDF could not be stored. Its text is saved."));
  }
  async function openLinkedin() {
    const typed = $("#profile")?.elements.linkedin.value ?? data.linkedin;
    // LinkedIn sends "me" to the profile of whoever is signed in.
    const url = linkedinUrl(typed) || "https://www.linkedin.com/in/me/";
    if (
      (await api.open(url, "chrome")) !== true &&
      (await api.open(url, "default")) !== true
    )
      problem("Couldn’t open your browser. Go to " + url);
  }
  let importRevision = 0;
  document.addEventListener("change", async (e) => {
    const el = e.target;
    if (el.dataset.into) {
      const revision = ++importRevision;
      if (!el.files.length) return;
      const target = el.form.elements[el.dataset.into],
        name = draftName(target);
      const current = () => revision === importRevision && target.isConnected;
      const drop = el.closest("label");
      drop.classList.add("reading");
      try {
        if (!/\.(pdf|docx|txt|md)$/i.test(el.files[0].name))
          return problem("Choose a PDF, DOCX, TXT or MD file.");
        const { text, linkedin } = await readFile(el.files[0]);
        if (!current()) return;
        if (text.length > 500000)
          return problem("Choose a document with at most 500,000 characters.");
        if (!text.trim()) throw Error();
        const before = target.value,
          earlier = newFile;
        const pdf = /\.pdf$/i.test(el.files[0].name);
        const original = el.dataset.into !== "profile" && agentPage() !== 1;
        const chosen = original &&
          !demo() && {
            id: uuid(),
            name: el.files[0].name,
            bytes: pdf && new Uint8Array(await el.files[0].arrayBuffer()),
          };
        if (!current()) return;
        const fill = (value, file) => {
          if (chosen) set({ newFile: file });
          keepDraft(name, value);
          // Undo can come after leaving the page and returning.
          const field = [...main.querySelectorAll("textarea")].find(
            (el) => draftName(el) === name,
          );
          if (field) {
            field.value = value;
            editing.delete(field.name);
            render();
          }
        };
        const own =
          !linkedin || (drafts()["profile:linkedin"] ?? data.linkedin);
        if (!own && page === "Profile") keepDraft("profile:linkedin", linkedin);
        else if (!own) data.linkedin = linkedin;
        // A new document without a PDF must not keep showing the old one.
        fill(text, pdf ? chosen : chosen && { ...chosen, bytes: null });
        toast(
          "Imported " +
            words(text) +
            " words" +
            (own ? "" : " and your LinkedIn link") +
            ". Check that nothing is missing.",
          before.trim() ? [["Undo", () => fill(before, earlier)]] : [],
        );
      } catch (err) {
        if (!current()) return;
        console.error(err);
        problem(
          "Import failed. Use a file under 12 MB and at most 100 PDF pages, or paste the text.",
        );
      } finally {
        drop.classList.remove("reading");
        // Lets the same file be chosen again, unless a newer one is being read.
        if (revision === importRevision) el.value = "";
      }
    }
  });
  // Files can be dropped anywhere on a page that imports one.
  const hasFile = (e) => e.dataTransfer.types.includes("Files");
  document.addEventListener("dragover", (e) => {
    if (hasFile(e)) e.preventDefault();
  });
  document.addEventListener("drop", (e) => {
    if (!hasFile(e)) return;
    e.preventDefault();
    const input =
      e.target.closest?.(".source")?.querySelector("[data-into]") ??
      $("[data-into]");
    if (!input || dialog.open || !e.dataTransfer.files.length) return;
    input.files = e.dataTransfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  document.addEventListener("input", (e) => {
    if (e.target.matches("#profile textarea, #run textarea")) importRevision++;
    // Keep the editor open while someone is typing in it.
    if (e.target.matches(".doc textarea")) editing.add(e.target.name);
  });
  return { drawSheets, paper, linkedinHelp, upload, keepFile, openLinkedin };
}
