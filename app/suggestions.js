// Deciding on what the AI suggests: new wording, and roles it found.
import { day, version } from "./data.js";
import {
  duplicateOf,
  findPassage,
  logged,
  openings,
  suggested,
  suggestions,
  update,
} from "./records.js";
import { on } from "./actions.js";
import { $, area, dialog, esc, main, uuid } from "./dom.js";
import { modal, problem, toast } from "./messages.js";
import { commit, go, render, undoable } from "./shell.js";
import { data, drafts, reviewing, save, session, set } from "./state.js";

export function createSuggestions({ apply, product }) {
  // Save openings the search found, as roles to decide on.
  function saveRoles(i, n) {
    const store = data,
      found = openings(session, i).filter(
        (_, at) => n === undefined || at === n,
      );
    const added = [];
    for (const {
      name,
      company,
      location,
      pay,
      posted,
      why,
      channel,
    } of found) {
      const x = { id: uuid(), name, company, location, pay, channel };
      if (duplicateOf(x, [...store.jobs, ...added])) continue;
      update(x, { date: day(), due: "", next: "", notes: "", status: "Saved" });
      const note = [posted && "Posted " + posted + ".", why]
        .filter(Boolean)
        .join(" ");
      Object.assign(
        x,
        logged(x, { at: day(), note: ("Found by AI. " + note).trim() }),
      );
      added.push(x);
    }
    store.jobs.unshift(...added);
    save();
    render();
    toast(
      added.length === 1
        ? added[0].name + " at " + added[0].company + " saved"
        : added.length + " roles saved",
      [
        [
          "View",
          () => {
            go("Applications");
            set({ filter: "Saved" });
            render();
          },
        ],
        ...undoable(
          () => (store.jobs = store.jobs.filter((x) => !added.includes(x))),
        ),
      ],
    );
  }
  // Show a mark and its suggestion together.
  function showMark(key) {
    const x = suggestions(session).find((x) => x.key === key);
    if (x && x.state !== reviewing) {
      set({ reviewing: x.state });
      render();
    }
    for (const el of main.querySelectorAll(".on")) el.classList.remove("on");
    for (const el of [
      main.querySelector(`.desk [data-mark="${key}"]`),
      main.querySelector(`.suggestion[data-key="${key}"]`),
    ]) {
      el?.classList.add("on");
      el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }
  // Where the reviewed resume is kept: [object, field, its unsaved copies].
  function home(s) {
    const x = version(data, s.resume),
      checking = (drafts()["version:0"] ?? "") === (s.resume ?? "");
    return [
      ...(x ? [x, "text"] : [data, "resume"]),
      [
        x ? `resume:${x.id}:text` : "profile:resume",
        ...(checking ? ["tool:0"] : []),
      ],
    ];
  }
  // The saved resume with every change that needs nothing from the user.
  function acceptAll() {
    const store = data,
      s = session,
      [place, field, copies] = home(s),
      before = place[field],
      decided = s.decisions,
      kept = { ...drafts() };
    const base = product.baseText(s, suggestions(s));
    const list = suggestions(s).filter(
      (x) =>
        x.state === "open" &&
        !gaps.test(x.after) &&
        // Later answers can rewrite the same bullet. Use what is on screen.
        x.message === Math.max(...suggestions(s).map((x) => x.message)),
    );
    const { text, used } = suggested(base, list);
    place[field] = text;
    for (const name of copies) delete drafts()[name];
    s.decisions = { ...decided };
    for (const x of used) s.decisions[x.key] = "accepted";
    commit();
    toast(
      used.length === 1
        ? "1 change accepted"
        : used.length + " changes accepted",
      undoable(() => {
        if (place[field] !== text)
          return problem("Your resume changed since, so it was left as it is.");
        place[field] = before;
        for (const name of copies)
          if (kept[name] !== undefined) store.drafts[name] ??= kept[name];
        if (decided) s.decisions = decided;
        else delete s.decisions;
      }),
    );
  }
  const gaps = /\[[^\]]*\]/;
  const suggestion = (key) => suggestions(session).find((x) => x.key === key);
  // Returns a function that puts the earlier decision back.
  function decide(key, value) {
    const s = session,
      before = s.decisions;
    s.decisions = { ...before, [key]: value };
    if (!value) delete s.decisions[key];
    return () => {
      if (before) s.decisions = before;
      else delete s.decisions;
    };
  }
  // Put a suggestion into the saved resume or LinkedIn text.
  function accept(x, text) {
    const linkedin = session.index === 1,
      kept = drafts(),
      [store, name, unsaved] = linkedin
        ? [data, "profile", ["profile:profile", "tool:1"]]
        : home(session);
    // Unsaved copies get the same edit, or they would bring the old text back.
    const copies = [[store, name], ...unsaved.map((key) => [kept, key])];
    const before = copies.map(([from, key]) => from[key]),
      was = findPassage(store[name], x.before, !linkedin)?.now ?? x.before;
    const swap = (from) => {
      const match = findPassage(from, x.before, !linkedin);
      return match
        ? from.slice(0, match.start) +
            text.trim() +
            from.slice(match.start + match.now.length)
        : from;
    };
    for (const [from, key] of copies)
      if (from[key] !== undefined) from[key] = swap(from[key]);
    const after = copies.map(([from, key]) => from[key]);
    const reopen = decide(x.key, "accepted");
    rewritten.delete(x.after);
    commit();
    toast(
      store === data
        ? (linkedin ? "LinkedIn text" : "Resume") + " updated in your profile"
        : store.name + " updated",
      undoable(() => {
        // Later typing stays, also in a copy started since. Only the passage
        // goes back.
        copies.forEach(([from, key], i) => {
          if (from[key] === undefined) return;
          from[key] =
            from[key] === after[i]
              ? before[i]
              : from[key].replace(text.trim(), () => was);
        });
        reopen();
      }),
    );
  }
  // Text typed into a suggestion that was not accepted yet.
  const rewritten = new Map();
  function adjust(x) {
    modal(
      "Edit before accepting",
      `<div class="was"><small>In your profile now</small><p>${esc(x.before)}</p></div>` +
        area("New text", "bullet", rewritten.get(x.after) ?? x.after) +
        '<p id="wrong" class="error" role="alert"></p>' +
        `<p>${gaps.test(x.after) ? "Replace each [bracketed] question with a fact you can defend, or remove it." : "Check that every word is true before you use it."} This changes the text saved in your profile, which every tool uses. Your original file stays the same.</p>`,
      ({ bullet }) => {
        if (gaps.test(bullet) || !bullet.trim()) {
          $("#wrong").textContent = bullet.trim()
            ? "Replace the [bracketed] questions with real facts first."
            : "Write the new text first.";
          field.setAttribute("aria-invalid", "true");
          return field.focus();
        }
        accept(x, bullet);
      },
      "Accept",
    );
    const field = dialog.querySelector("textarea");
    field.setAttribute("aria-describedby", "wrong");
    field.oninput = (e) => {
      field.removeAttribute("aria-invalid");
      rewritten.set(x.after, e.target.value);
      $("#wrong").textContent = "";
    };
  }
  function settle(k, value) {
    const back = decide(k, value);
    save();
    render();
    toast(value ? "Suggestion dismissed" : "Back to review", undoable(back));
  }
  on({
    review(k) {
      set({ reviewing: k });
      render();
      $(`[data-do="review:${k}"]`).focus();
    },
    accept(k) {
      const x = suggestion(k);
      if (gaps.test(x.after)) adjust(x);
      else accept(x, x.after);
    },
    acceptAll() {
      acceptAll();
    },
    async copySuggested() {
      const all = suggestions(session),
        i = Math.max(...all.map((x) => x.message));
      const open = all.filter((x) => x.message === i && x.state === "open");
      await navigator.clipboard.writeText(
        suggested(product.baseText(session, all), open).text,
      );
      toast(
        open.some((x) => gaps.test(x.after))
          ? "Resume copied. Fill in the [brackets] before you use it."
          : "Resume copied",
      );
    },
    "save-role"(k, id) {
      saveRoles(Number(k), Number(id));
    },
    "role-apply"(k, id) {
      const x = openings(session, Number(k))[id];
      if (!duplicateOf({ ...x, id: "" }, data.jobs))
        saveRoles(Number(k), Number(id));
      apply([duplicateOf({ ...x, id: "" }, data.jobs).id]);
    },
    "save-roles"(k) {
      saveRoles(Number(k));
    },
    async "role-link"(k, id) {
      if (
        (await api.open(openings(session, k)[id].channel, "default")) !== true
      )
        problem("Couldn’t open your browser.");
    },
    adjust(k) {
      adjust(suggestion(k));
    },
    async "copy-suggestion"(k) {
      await navigator.clipboard.writeText(suggestion(k).after);
      toast("Suggestion copied");
    },
    mark(k) {
      showMark(k);
    },
    markup(k) {
      set({ changed: k === "changes" });
      render();
      $(`[data-do="markup:${k}"]`).focus();
    },
    reject: (k) => settle(k, "dismissed"),
    reopen: (k) => settle(k),
  });
}
