// Work stories for interviews and applications: writing them, what the AI
// scored, and which kinds of question they cover.
import { agents, criteria, day, prompt, themes } from "./data.js";
import { shared, storyReview } from "./records.js";
import { on, onSubmit } from "./actions.js";
import { $, ago, blank, btn, esc, heading, icon, uuid, words } from "./dom.js";
import { problem, toast } from "./messages.js";
import { go, render } from "./shell.js";
import {
  data,
  drafts,
  dropDrafts,
  queue,
  running,
  save,
  session,
  set,
  shown,
  state,
} from "./state.js";

const gap = /\[[^\]]+\]/;
const input = (x) => x.title + "\n\n" + x.text;

export function createStories({ configure, generate, voice }) {
  const stories = () => data.stories ?? [];
  const sessions = (x) =>
    data.history.filter((s) => s.index === 9 && s.story === x.id);
  // Every scored version, oldest first. History keeps them newest first.
  const reviews = (x) =>
    sessions(x)
      .flatMap((s) => {
        const m = s.messages.findLast(
            (m) => m.role === "assistant" && storyReview(m),
          ),
          review = m && storyReview(m);
        return review ? [{ ...review, session: s }] : [];
      })
      .reverse();
  const busy = (x) =>
    sessions(x).find((s) => running.has(s.id) || queue.includes(s));

  const bar = (score, label) =>
    `<span class="meter" role="img" aria-label="${label}"><i style="width:${score * 10}%"></i></span>`;
  function scorecard(review, before) {
    return `<dl class="scores">${review.scores
      .map(({ name, score, evidence, raise }) => {
        const was = before?.scores.find((x) => x.name === name)?.score;
        return `<div><dt>${name}</dt><dd>${bar(score, `${name}: ${score} out of 10`)}<b>${score}</b>${was === undefined || was === score ? "" : `<small>was ${was}</small>`}${raise ? `<p>${esc(raise)}</p>` : ""}${evidence && !/^none\.?$/i.test(evidence) ? `<p class="hint">From your story: ${esc(evidence)}</p>` : ""}</dd></div>`;
      })
      .join("")}</dl>`;
  }
  // What a finished session shows above the full answer.
  function answer(s, m) {
    const review = storyReview(m);
    if (!review) return null;
    const x = stories().find((x) => x.id === s.story),
      list = x ? reviews(x) : [],
      at = list.findIndex((r) => r.session === s);
    return `${scorecard(review, list[at - 1])}${x ? `<div class="quick">${btn("story:" + x.id, "Back to this story", "book-open")}</div>` : ""}`;
  }

  // The best scored story for each kind of question.
  function coverage(list) {
    return `<section><h2>Questions you have a story for</h2><div class="cover">${themes
      .map((name) => {
        const [best] = list
          .flatMap(({ x, last }) => {
            const theme = last?.themes.find((t) => t.name === name);
            return theme ? [{ x, last, theme }] : [];
          })
          .sort(
            (a, b) =>
              (b.theme.fit === "Strong") - (a.theme.fit === "Strong") ||
              b.last.overall - a.last.overall,
          );
        return best
          ? `<div><b>${name}</b>${bar(best.last.overall, `${name}: best story scored ${best.last.overall} out of 10`)}<span>${best.last.overall}</span><p>${btn("story:" + best.x.id, best.x.title, "", "link")}${best.theme.fit === "Strong" ? "" : "<small>Possible fit</small>"}</p></div>`
          : `<div class="none"><b>${name}</b>${bar(0, name + ": no story yet")}<span></span><p>No story yet</p></div>`;
      })
      .join("")}</div></section>`;
  }
  // Averages over the latest score of every story.
  function habits(list) {
    const scored = list.filter(({ last }) => last);
    const rows = criteria
      .map((name) => {
        const found = scored
          .map(({ last }) => last.scores.find((x) => x.name === name)?.score)
          .filter(Boolean);
        return {
          name,
          mean: found.length
            ? Math.round(
                (10 * found.reduce((sum, n) => sum + n, 0)) / found.length,
              ) / 10
            : 0,
        };
      })
      .filter((x) => x.mean);
    const low = [...rows].sort((a, b) => a.mean - b.mean)[0];
    return `<section><h2>How you tell them</h2><div class="cover short">${rows.map(({ name, mean }) => `<div><b>${name}</b>${bar(mean, `${name}: ${mean} out of 10 on average`)}<span>${mean}</span></div>`).join("")}</div><p class="hint">Average of ${scored.length === 1 ? "1 scored story" : scored.length + " scored stories"}.${scored.length > 1 ? ` ${low.name} is the one to work on first.` : ""} Scores are the AI's opinion, not a prediction.</p></section>`;
  }
  function row({ x, list, last }) {
    const first = list[0];
    return `<button type="button" class="item clip" data-do="story:${x.id}">${icon("book-open")}<span><b>${esc(x.title)}</b><p>${esc(x.text)}</p></span>${
      busy(x)
        ? '<em class="s-running">Scoring</em>'
        : last
          ? `<em class="${last.overall < 4 ? "late" : last.overall < 7 ? "soon" : "s-offer"}">${first !== last && first.overall !== last.overall ? `${first.overall} → ` : ""}${last.overall}/10</em>`
          : "<em>Not scored</em>"
    }<small>${ago(x.date)}</small></button>`;
  }
  function page() {
    if (shown === "new") return editor(null);
    const open = stories().find((x) => x.id === shown);
    if (open) return editor(open);
    const list = stories().map((x) => {
      const list = reviews(x);
      return { x, list, last: list.at(-1) };
    });
    return (
      heading(
        "Stories",
        "Your best work, ready for interviews and application questions.",
        btn("story:new", "Add story", "plus", list.length ? "primary" : ""),
      ) +
      (list.length
        ? (list.some(({ last }) => last)
            ? `<div class="split">${coverage(list)}${habits(list)}</div>`
            : "") +
          `<section class="section"><h2>Your stories</h2>${list.map(row).join("")}</section>`
        : blank(
            "book-open",
            "No stories yet",
            "Write about a time you led, disagreed, failed or fixed something hard. The AI scores it on seven criteria and asks what is missing.",
            btn("story:new", "Write your first story", "plus", "primary"),
          ))
    );
  }
  const length = (text) => {
    const n = words(text);
    return n
      ? `${n} ${n === 1 ? "word" : "words"}, about ${Math.max(1, Math.round(n / 140))} min to say out loud`
      : "Two minutes out loud is about 280 words.";
  };
  function editor(x) {
    const id = x?.id ?? "new",
      draft = `story:${id}:`,
      value = (name) => drafts()[draft + name] ?? x?.[name] ?? "",
      edited = Object.keys(drafts()).some((name) => name.startsWith(draft));
    const list = x ? reviews(x) : [],
      last = list.at(-1),
      now = x && busy(x);
    return (
      heading(
        x?.title ?? "New story",
        last
          ? `Scored ${last.overall}/10 · ${ago(last.session.date)}`
          : "Write it the way you would say it. It does not have to be polished.",
        x ? btn("delete:stories:" + id, "Delete", "trash", "danger") : "",
        btn("nav:Stories", "All stories", "arrow-left", "link"),
      ) +
      `<div class="split story"><form id="story" class="stack" data-id="${id}">
 <div id="story-edited" class="notice" ${edited ? "" : "hidden"}>Unsaved edits${btn("story-discard", "Discard")}</div>
 <label>Name<input name="title" value="${esc(value("title"))}" maxlength="200" required pattern=".*\\S.*" placeholder="For example, The migration that almost failed"></label>
 <label>What happened<textarea name="text" required placeholder="What was going on? What did you do yourself, and why that way? What changed, and how do you know?">${esc(value("text"))}</textarea></label>
 <p class="hint" id="story-length">${length(value("text"))}</p>
 ${voice.bar(draft + "text")}
 <label>What I learned (never sent to AI)<textarea name="lesson" class="short" placeholder="What would you do differently now?">${esc(value("lesson"))}</textarea></label>
 <label class="check"><input type="checkbox" name="use" ${x?.use ? "checked" : ""}>Let AI use this story to draft application answers</label>
 <section class="sent"><h2>Sent to your agent when you score it</h2><ul><li class="check">${icon("check", 14)}<span>The name and what happened. Leave out anything confidential</span></li><li class="check">${icon("check", 14)}<span>Target role${data.target ? ": " + esc(data.target) : ", which you have not set yet"}</span></li><li class="minus">${icon("minus", 14)}<span>Not sent: what you learned, your resume and contacts</span></li></ul><details><summary>Instructions for this tool</summary><p>${esc(prompt(9, "", null, data)[0].content)}</p></details></section>
 <footer>${now ? btn("session:" + now.id, "Scoring now", "sparkles") : btn("story-score", last ? "Save and score again" : "Save and score", "sparkles")}<button class="primary">Save</button></footer></form>
 <section>${
   last
     ? `<div class="row"><h2>Scorecard</h2>${btn("session:" + last.session.id, "Full feedback", "", "link")}</div>${shared(last.session).input === input(x) ? "" : '<p class="hint">You have changed the story since this score.</p>'}${list.length > 1 ? `<p class="hint">Overall over time: ${list.map((r) => r.overall).join(" → ")}</p>` : ""}${scorecard(last, list.at(-2))}${last.draft ? `<div class="quick">${btn("story-draft", "Edit the stronger version", "pencil")}</div><p class="hint">Puts the AI's wording in the box. Nothing is saved until you save it.</p>` : ""}`
     : `<h2>What gets scored</h2><ul class="rubric">${criteria.map((name) => `<li>${name}</li>`).join("")}</ul><p class="hint">Each gets 1 to 10, the words it is based on, and what would raise it.</p>`
 }</section></div>`
    );
  }
  function open(id) {
    go("Stories");
    set({ shown: id });
    render();
  }
  // Saves the open form and returns the story, or nothing if it is incomplete.
  function keep() {
    const form = $("#story");
    if (!form.reportValidity()) return;
    const v = Object.fromEntries(new FormData(form));
    if (!v.text.trim()) return problem("Write what happened first.");
    let x = stories().find((x) => x.id === form.dataset.id);
    if (!x) (data.stories ??= []).unshift((x = { id: uuid(), date: day() }));
    Object.assign(x, {
      title: v.title.trim(),
      text: v.text.trim(),
      lesson: v.lesson.trim(),
      use: v.use === "on",
    });
    dropDrafts(`story:${form.dataset.id}:`);
    save();
    return x;
  }
  function score() {
    const x = keep();
    if (!x) return;
    set({ shown: x.id });
    render();
    if (!state.config.provider) return configure();
    if (busy(x)) return;
    set({
      session: {
        index: 9,
        id: uuid(),
        title: agents[9][0] + " · " + x.title,
        config: { ...state.config },
        date: day(),
        messages: prompt(9, input(x), undefined, data),
        story: x.id,
      },
    });
    data.history.unshift(session);
    set({ page: "History" });
    generate(session);
  }
  document.addEventListener("input", (e) => {
    if (e.target.form?.id !== "story") return;
    $("#story-edited").hidden = false;
    if (e.target.name === "text")
      $("#story-length").textContent = length(e.target.value);
  });
  onSubmit({
    story() {
      const x = keep();
      if (!x) return;
      set({ shown: x.id });
      render();
      toast(
        x.use && gap.test(x.text)
          ? "Saved. Fill in the [brackets] before AI can use it in applications."
          : "Story saved",
      );
    },
  });
  on({
    story(k) {
      open(k);
    },
    "story-score": score,
    "story-discard"() {
      dropDrafts(`story:${$("#story").dataset.id}:`);
      save();
      render();
    },
    "story-draft"() {
      const x = stories().find((x) => x.id === shown);
      drafts()[`story:${x.id}:text`] = reviews(x).at(-1).draft;
      save();
      render();
      $("#story [name=text]").focus();
    },
  });
  return { answer, page };
}
