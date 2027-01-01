// One AI session: its messages, the reply form and trying again.
import { marked } from "./vendor/marked.esm.js";
import { agents, webTools } from "./data.js";
import { findQuote, shared, storyReview, suggestions } from "./records.js";
import { on, onSubmit } from "./actions.js";
import {
  $,
  ago,
  area,
  btn,
  dialog,
  esc,
  heading,
  icon,
  main,
  shortcut,
} from "./dom.js";
import { modal, problem, toast } from "./messages.js";
import { render } from "./shell.js";
import { tokens } from "./usage.js";
import {
  agentName,
  changed,
  data,
  draftName,
  drafts,
  keepDraft,
  paused,
  queue,
  reviewing,
  running,
  save,
  session,
  state,
} from "./state.js";

export function createConversation({
  configure,
  generate,
  openSession,
  product,
  progress,
  research,
  sessionAgent,
  stories,
  voice,
}) {
  // Very long or malformed replies can stall the Markdown parser, so show those as text.
  // Only web searches may show links, since those are their sources.
  function markdown(text, links) {
    try {
      if (text.length > 20000) throw Error();
      return DOMPurify.sanitize(marked.parse(text), {
        ALLOWED_TAGS:
          "p strong em ol ul li h1 h2 h3 h4 hr br blockquote code pre table thead tr th td tbody"
            .split(" ")
            .concat(links ? "a" : []),
        ALLOWED_ATTR: links ? ["href"] : [],
        ALLOWED_URI_REGEXP: /^https?:\/\//i,
      });
    } catch {
      return `<pre>${esc(text)}</pre>`;
    }
  }
  const followUps = [
    [
      "Which keywords am I missing for this role?",
      "Write a summary for my target role",
    ],
    ["Give me three headline options", "Shorten the About section"],
    ["Give me a hint", "Finish the interview and debrief me"],
    ["Make it shorter", "Write a follow-up for next week"],
    ["Ask me the hardest question", "Which gap should I work on first?"],
    ["Turn this into a study plan", "What would a senior answer add?"],
    ["Which gap matters most?", "How should I explain the gaps?"],
    ["What changed in the last month?", "Who are the main competitors?"],
    ["Find more like these", "Only show remote roles"],
    ["Make it shorter", "How would I use this in a cover letter?"],
  ];
  function contextView(s) {
    const { target, role, resume, input } = shared(s);
    const items = [
      ["Target role", target],
      ["Application", role && role.title + " at " + role.company],
      ["Job notes", role?.description],
      [agents[s.index][3].replace(" (optional)", ""), input],
      ["Saved resume", resume],
    ].filter(([, text]) => text);
    return `<details class="context"><summary>What was shared</summary><dl>${items.map(([name, text]) => `<dt>${name}</dt><dd>${esc(text)}</dd>`).join("")}</dl></details>`;
  }
  function conversation() {
    const s = session,
      queued = queue.includes(s),
      busy = queued || running.has(s.id),
      end = s.messages.length - 1;
    return (
      heading(
        s.title,
        [sessionAgent(s), ago(s.date), s.usage && tokens(s.usage)]
          .filter(Boolean)
          .join(" · "),
        busy
          ? btn("stop", "Stop", "square")
          : btn("delete:history:" + s.id, "Delete", "trash", "danger"),
        btn("nav:History", "History", "arrow-left", "link"),
      ) +
      contextView(s) +
      (end > 1
        ? `<p class="hint">${icon("sparkles", 13)}Written by AI. Treat it as suggestions and check facts before you use them.</p>`
        : "") +
      s.messages
        .slice(2)
        .map((m, i) =>
          m.role === "user"
            ? `<section class="said"><small>You</small><p>${esc(m.content)}</p></section>`
            : `${answer(s, m, i + 2)}<div class="after">${btn(i + 2 === end ? "copy" : "copy:" + (i + 2), "Copy", "copy", "link")}${s.index === 3 ? btn("log:" + (i + 2), "Save to outreach", "send", "link") : ""}${s.index === 2 ? voice.reader(s, i + 2) : ""}</div>`,
        )
        .join("") +
      (queued
        ? paused
          ? '<div class="pending" role="status"><div><b>Paused</b><p>Choose Continue now above to start the waiting sessions.</p></div></div>'
          : '<div class="pending" role="status"><span class="spin"></span><div><b>Queued</b><p>This starts when the sessions before it finish. Keep RayJobPrep open.</p></div></div>'
        : busy
          ? progress.view(s, running.get(s.id)) + upNext(s)
          : s.error
            ? failure(s)
            : `<form id="reply" class="stack">${area("Your reply", "answer", drafts()["reply:" + s.id], "Ask a follow-up or answer the question…")}${controls(s)}<footer><div class="quick">${followUps[s.index].map((text) => btn("suggest:" + text, text)).join("")}</div><button class="primary" title="${shortcut("Enter")}">Send reply</button></footer></form>`)
    );
  }
  const controls = (s) =>
    voice.bar("reply:" + s.id) + (s.index === 2 ? voice.option() : "");
  // Written while the agent works, and sent once its answer is there.
  function upNext(s) {
    return (
      (s.next
        ? `<section class="said next"><small>Sends when this answer is done</small><p>${esc(s.next)}</p><div class="quick">${btn("next-edit", "Edit", "pencil")}${btn("next-remove", "Remove", "x")}</div></section>`
        : "") +
      `<form id="reply" class="stack">${area(s.next ? "Add to your next message" : "Your next message", "answer", drafts()["reply:" + s.id], "Write it now. It is sent when this answer is done…")}${controls(s)}<footer><button class="primary" title="${shortcut("Enter")}">Send when done</button></footer></form>`
    );
  }
  // Suggestions come first. The full text stays one click away.
  function answer(s, m, i) {
    const text = `<article>${markdown(m.content, webTools.includes(s.index))}</article>`;
    if (s.index === 7) {
      const name = shared(s).role?.company ?? "",
        sheet = research.sheet(m, i, name, i === s.messages.length - 1);
      if (sheet)
        return `${sheet}<details class="written"><summary>Answer as written</summary>${text}</details>`;
    }
    const scored = s.index === 9 && stories.answer(s, m);
    if (scored)
      return `<article>${markdown(product.summary(m))}</article>${scored}<article>${markdown(storyReview(m).rest)}</article><details class="written"><summary>Answer as written</summary>${text}</details>`;
    const latest = Math.max(...suggestions(s).map((x) => x.message));
    const review =
      product.review(s, i, reviewing, changed, i === latest) ||
      product.roles(s, i);
    return review
      ? `<article>${markdown(product.summary(m))}</article>${review}<details class="written"><summary>${s.index === 8 ? "Full answer" : "Full written review"}</summary>${text}</details>`
      : text;
  }
  function failure(s) {
    const stopped = s.error === "Stopped",
      interrupted = s.error.startsWith("Interrupted");
    const help = stopped
      ? "You stopped this request."
      : interrupted
        ? "RayJobPrep closed before the answer arrived."
        : /quota|rate|limit|capacity/i.test(s.error)
          ? "This usually means your plan's limit. Try later or switch to another agent."
          : /sign|log ?in|auth|credential|401/i.test(s.error)
            ? "Your agent may be signed out. Choose Change agent for the sign-in command."
            : "";
    return `<section class="failed"><b>${stopped ? "Stopped" : interrupted ? "Interrupted" : esc(s.config.provider || "The agent") + " could not finish"}</b>${stopped || interrupted ? "" : `<pre>${esc(s.error)}</pre>`}<p>${help} Your text is saved, so you can try again.${drafts()["reply:" + s.id]?.trim() ? " Your next message was not sent. It is kept for after this answer." : ""}</p><div class="quick">${btn("retry", state.config.provider ? "Try again with " + state.config.provider : "Try again", "refresh-cw")}${btn("config", "Change agent", "cpu")}${help ? "" : btn("report:session", "Report a problem", "bug")}</div></section>`;
  }
  function enhance() {
    if (!session) return;
    // The address is shown, so a link cannot pretend to go somewhere else.
    for (const a of main.querySelectorAll("article a[href]")) {
      a.title = a.href;
      if (a.textContent.trim() === a.getAttribute("href"))
        a.textContent = new URL(a.href).hostname.replace(/^www\./, "");
    }
    const resume = session.index === 6 ? shared(session).resume : "";
    for (const table of main.querySelectorAll("article table")) {
      const wrap = document.createElement("div");
      wrap.className = "scroll";
      table.replaceWith(wrap);
      wrap.append(table);
      const heads = [...table.querySelectorAll("th")].map((th) =>
        th.textContent.trim().toLowerCase(),
      );
      const names = [...table.querySelectorAll("th")].map(
        (th) => th.textContent,
      );
      const score = heads.indexOf("score"),
        evidence = heads.indexOf("evidence");
      for (const { cells } of table.querySelectorAll("tbody tr")) {
        // Narrow windows stack the cells and show these names beside them.
        [...cells].forEach((cell, i) => (cell.dataset.label = names[i] ?? ""));
        const n = parseFloat(cells[score]?.textContent);
        if (n) {
          cells[score].innerHTML =
            `<em class="${n < 4 ? "late" : n < 7 ? "soon" : "s-offer"}">${esc(cells[score].textContent)}</em>`;
        }
        // Whether a quote is real is the one claim the app can check itself.
        const quote = cells[evidence]?.textContent.trim();
        if (resume && quote && !/^(none|n\/a|-|—)\.?$/i.test(quote)) {
          const real = findQuote(resume, quote);
          cells[evidence].insertAdjacentHTML(
            "beforeend",
            `<small class="${real ? "verified" : "unverified"}">${real ? "Found in your resume" : "Not word for word in your resume"}</small>`,
          );
        }
      }
    }
  }
  function continueSession(answer) {
    const s = session;
    const retry = answer === undefined;
    const target =
      retry || s.restored || !s.config.provider
        ? { ...state.config }
        : s.config;
    if (!target.provider) return configure();
    const send = () => {
      if (session !== s || running.has(s.id)) return;
      s.config = target;
      delete s.restored;
      if (!retry) {
        s.messages.push({ role: "user", content: answer });
        delete drafts()["reply:" + s.id];
      }
      generate(s);
    };
    if (!s.restored && s.config.provider === target.provider) return send();
    modal(
      "Share conversation with " + target.provider + "?",
      "<p>" +
        (s.restored ? "This conversation came from a backup. " : "") +
        "Sending will share the full conversation, including any resume and job notes in the session context, with " +
        esc(agentName(target)) +
        ". Future replies will use this agent.</p>",
      () => {
        dialog.close();
        send();
      },
      "Share and send",
    );
  }
  onSubmit({
    reply(v) {
      if (!v.answer.trim()) return;
      if (!running.has(session.id)) return continueSession(v.answer);
      session.next = [session.next, v.answer.trim()]
        .filter(Boolean)
        .join("\n\n");
      delete drafts()["reply:" + session.id];
      save();
      render();
    },
  });
  document.addEventListener("click", async (e) => {
    const source = e.target.closest("article a[href]");
    if (!source) return;
    e.preventDefault();
    if ((await api.open(source.href, "default")) !== true)
      problem("Couldn’t open your browser. Copy the link into your browser.");
  });
  on({
    retry(k) {
      if (k) openSession(data.history.find((s) => s.id === k));
      continueSession();
    },
    "next-edit"() {
      const s = session;
      if (!s.next) return;
      keepDraft(
        "reply:" + s.id,
        [s.next, drafts()["reply:" + s.id]].filter(Boolean).join("\n\n"),
      );
      delete s.next;
      save();
      render();
      $("#reply textarea").focus();
    },
    "next-remove"() {
      const s = session,
        text = s.next;
      delete s.next;
      save();
      render();
      toast("Next message removed", [
        [
          "Undo",
          () => {
            // The answer may be done by now, so it goes back to the box.
            keepDraft("reply:" + s.id, text);
            render();
          },
        ],
      ]);
    },
    async copy(k) {
      await navigator.clipboard.writeText(session.messages.at(k ?? -1).content);
      toast("Copied response");
    },
    suggest(k) {
      const el = $("#reply textarea");
      el.value = [el.value.trim(), k].filter(Boolean).join("\n");
      keepDraft(draftName(el), el.value);
      el.focus();
    },
  });
  return { markdown, conversation, enhance };
}
