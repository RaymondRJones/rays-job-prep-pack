// The Profile page.
import { linkedinUrl } from "./resume.js";
import { on, onSubmit } from "./actions.js";
import { $, btn, field, heading, lock, words } from "./dom.js";
import { hide, toast } from "./messages.js";
import { render } from "./shell.js";
import { data, drafts, dropDrafts, editing, save, starting } from "./state.js";

export function createProfile({
  details,
  keepFile,
  linkedinHelp,
  nextStep,
  openLinkedin,
  paper,
  upload,
}) {
  const profileFields = ["target", "resume", "profile", "linkedin"];
  const unsavedProfile = () =>
    profileFields.some(
      (name) =>
        (drafts()["profile:" + name] ?? data[name] ?? "") !==
        (data[name] ?? ""),
    );
  function profile() {
    const value = (name) => drafts()["profile:" + name] ?? data[name] ?? "";
    return (
      heading(
        "Profile",
        starting()
          ? "Add your resume, or connect Simplify to bring it in."
          : "Your AI tools start from this. It is only sent when you start a session.",
        lock(),
      ) +
      `<form id="profile" class="stack"><div class="pair"><div class="source">${paper("Resume", "resume", value("resume"), "Paste your resume or import a file.")}<div class="row"><small data-count="resume"></small>${btn("nav:Resumes", "Versions" + (data.resumes?.length ? ` (${data.resumes.length})` : ""), "file-text", "link")}${btn("copyResume", "Copy", "copy", "link")}</div>${upload("resume", "resume")}</div>
 <div class="source">${field("Target role", "target", value("target"), "text", 'placeholder="For example, Senior Backend Engineer"')}${field("LinkedIn link", "linkedin", value("linkedin"), "text", 'placeholder="linkedin.com/in/your-name"')}${paper("LinkedIn profile", "profile", value("profile"), "Paste your headline, About section and experience.")}<div class="row"><small data-count="profile"></small></div>${upload("profile", "LinkedIn PDF")}${linkedinHelp()}</div></div>
 <footer>${btn("assist-setup", "My details", "list-checks")}${btn("answers", "Saved answers (" + (data.answers?.length || 0) + ")", "list-checks")}<span id="saved" role="status"></span>${btn("revert", "Discard changes", "", "link")}<button class="primary">${starting() ? "Save and continue" : "Save profile"}</button></footer></form>`
    );
  }
  function profileState() {
    if (!$("#profile")) return;
    const unsaved = unsavedProfile();
    $("#saved").textContent = unsaved
      ? "Unsaved changes. AI tools still use the last saved version."
      : "Saved";
    $("#saved").className = unsaved ? "unsaved" : "";
    $('[data-do="revert"]').hidden = !unsaved;
    for (const el of document.querySelectorAll("[data-count]")) {
      const n = words($("#profile").elements[el.dataset.count].value);
      el.textContent = n + (n === 1 ? " word" : " words");
    }
  }
  document.addEventListener("input", (e) => {
    if (e.target.form?.id === "profile") setTimeout(profileState);
  });
  onSubmit({
    profile(v) {
      hide();
      // The checkers start from the profile, so drop a draft the new text replaces.
      if (v.resume !== data.resume) delete drafts()["tool:0"];
      if (v.profile !== data.profile) delete drafts()["tool:1"];
      v.linkedin =
        linkedinUrl(v.linkedin) ||
        v.linkedin.trim() ||
        linkedinUrl(v.resume) ||
        linkedinUrl(v.profile);
      Object.assign(data, v);
      keepFile();
      dropDrafts("profile:");
      editing.clear();
      render();
      save().then((ok) => {
        if (!ok) return;
        toast(
          "Profile saved",
          details.missing()
            ? [["Fill in my details from it", details.openFilled]]
            : [],
        );
        nextStep();
      });
    },
  });
  on({
    linkedin() {
      openLinkedin();
    },
    editText(k) {
      editing[editing.has(k) ? "delete" : "add"](k);
      render();
      if (editing.has(k)) $("#text-" + k).focus();
    },
    revert() {
      const store = data,
        kept = { ...drafts() };
      dropDrafts("profile:");
      save();
      render();
      toast("Profile changes discarded", [
        [
          "Undo",
          () => {
            store.drafts = { ...kept, ...store.drafts };
            save();
            render();
          },
        ],
      ]);
    },
    async copyResume() {
      await navigator.clipboard.writeText($("#profile").elements.resume.value);
      toast("Copied resume");
    },
  });
  return { profileFields, unsavedProfile, profile, profileState };
}
