// Shows what an agent is doing while its answer is being written. Nothing here
// is saved or read for suggestions. The finished answer replaces all of it.
const stages = {
  thinking: "Thinking",
  searching: "Searching the web",
  reading: "Reading results",
  writing: "Writing the answer",
};
const hint =
  "This can take a few minutes, and stops by itself after 10. You can use the rest of the app meanwhile.";

// Makes one tree match another and leaves equal parts alone, so selected text
// stays selected. The sanitizer removes all attributes, so they never differ.
function patch(old, fresh) {
  const next = [...fresh.childNodes];
  for (const [i, node] of next.entries()) {
    const was = old.childNodes[i];
    if (!was) old.append(node);
    else if (was.isEqualNode(node)) continue;
    else if (was.nodeName !== node.nodeName) was.replaceWith(node);
    else if (was.nodeType !== Node.TEXT_NODE) patch(was, node);
    else if (node.data.startsWith(was.data))
      was.appendData(node.data.slice(was.length));
    else was.data = node.data;
  }
  while (old.childNodes.length > next.length) old.lastChild.remove();
}

export function createProgress(ui) {
  const { esc, main, say, markdown } = ui;
  const states = new Map(),
    spoken = new Set();
  const stage = (id) => stages[states.get(id)?.stage] ?? "";
  function line(id) {
    const now = states.get(id);
    return now?.stage === "searching" && now.query
      ? `${stages.searching} for “${now.query}”`
      : stage(id);
  }
  function detail(now) {
    if (now?.query && /searching|reading/.test(now.stage))
      return `Search ${now.searches}: “${now.query}”`;
    return now?.searches
      ? now.searches +
          (now.searches === 1 ? " search" : " searches") +
          " so far"
      : hint;
  }
  // Half of a link is noise, so show its words until the address is complete.
  const answer = (text) => markdown(text.replace(/\[([^\]]*)\]\([^)]*$/, "$1"));
  const note =
    "<small>Unfinished. It is saved when the answer is complete.</small>";

  function view(s, since) {
    const now = states.get(s.id);
    // Updates are spoken by say(), once per stage, and not from here.
    return `<div class="pending" role="status"><span class="spin"></span><div aria-live="off"><b>${esc(stage(s.id) || s.config.provider + " is working")}</b><p>${esc(detail(now))}</p></div><time data-since="${since}" aria-hidden="true"></time></div><section class="partial" aria-label="Answer so far">${now?.text ? `${note}<article>${answer(now.text)}</article>` : ""}</section>`;
  }
  function draw(id, now) {
    const slot = main.querySelector(".partial");
    if (!slot) return;
    const [title, text] = main.querySelectorAll(".pending b, .pending p");
    if (stage(id)) title.textContent = stage(id);
    if (text.textContent !== detail(now)) text.textContent = detail(now);
    if (!now.text) return slot.replaceChildren();
    if (!slot.firstChild) slot.innerHTML = note + "<article></article>";
    const fresh = document.createElement("template");
    fresh.innerHTML = answer(now.text);
    patch(slot.lastChild, fresh.content);
  }
  api.onProgress((id, now) => {
    if (!ui.running(id)) return;
    states.set(id, now);
    for (const el of main.querySelectorAll(`[data-do="session:${id}"] p`))
      if (line(id)) el.textContent = line(id);
    if (ui.current() !== id) return;
    draw(id, now);
    const key = id + now.stage;
    if (!/searching|writing/.test(now.stage) || spoken.has(key)) return;
    spoken.add(key);
    say(stage(id));
  });

  const blocks = (root) => [
    ...main.querySelectorAll(`${root} :is(p, li, h1, h2, h3, h4)`),
  ];
  // Forgets a request. Call the result after drawing the finished answer. It
  // keeps the line being read in place, or returns false when it is not there.
  function finish(id) {
    states.delete(id);
    for (const name of Object.keys(stages)) spoken.delete(id + name);
    const top = main.getBoundingClientRect().top;
    const read =
      ui.current() === id
        ? blocks(".partial")
            .map((el) => [el.textContent, el.getBoundingClientRect()])
            .filter(([, at]) => at.bottom > top && at.top < innerHeight)
        : [];
    return () => {
      const now = blocks("article").filter((el) => el.checkVisibility());
      for (const [text, at] of read) {
        const el = now.findLast((x) => x.textContent === text);
        if (!el) continue;
        main.scrollTop += el.getBoundingClientRect().top - at.top;
        return true;
      }
      return false;
    };
  }
  return { view, line, finish };
}
