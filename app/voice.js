// Speaking instead of typing, and reading interview questions aloud. Sound stays
// in memory: voice-capture.js hears it, voice-worker.js turns it into text, and
// nothing is saved or sent by itself.
import { on } from "./actions.js";
import { $, btn, dialog, esc, main } from "./dom.js";
import { closed, modal, problem, toast } from "./messages.js";
import { tick } from "./shell.js";
import { data, draftName, running, save, session, state } from "./state.js";

const rate = 16000,
  size = 512;
const blocks = (seconds) => Math.round((seconds * rate) / size);
// Splits what the microphone hears into phrases at pauses.
export function splitter(send) {
  let floor = 0.01,
    before = [],
    phrase = [],
    quiet = 0;
  function cut(at = phrase.length) {
    const done = phrase.slice(0, at);
    phrase = phrase.slice(at);
    quiet = 0;
    // A click or a knock is not speech.
    if (done.filter((x) => x.voice).length < blocks(0.25)) return;
    const sound = new Float32Array(done.length * size);
    done.forEach((x, i) => sound.set(x.block, i * size));
    send(sound);
  }
  return {
    add(block) {
      const level = Math.sqrt(block.reduce((sum, v) => sum + v * v, 0) / size);
      // The background is what remains between words, and may slowly get louder.
      floor =
        level < floor
          ? floor * 0.7 + level * 0.3
          : Math.min(floor * 1.003, 0.02);
      const voice = level > Math.max(0.004, floor * 3);
      if (!phrase.length) {
        before.push({ block, level, voice });
        if (before.length > blocks(0.4)) before.shift();
        // Start a little early, so the first sound is not cut off.
        if (before.length > 2 && before.slice(-3).every((x) => x.voice)) {
          phrase = before;
          before = [];
        }
      } else {
        phrase.push({ block, level, voice });
        quiet = voice ? 0 : quiet + 1;
        // The model is made for short phrases, so long ones end at any breath.
        if (quiet >= blocks(phrase.length > blocks(12) ? 0.25 : 0.8)) cut();
        else if (phrase.length >= blocks(25)) {
          const last = phrase.slice(-blocks(4)),
            lowest = Math.min(...last.map((x) => x.level));
          cut(
            phrase.length -
              last.length +
              last.findIndex((x) => x.level === lowest) +
              1,
          );
        }
      }
      return { level, voice };
    },
    end: () => cut(),
  };
}
// Markdown as lines a voice can read.
export function plain(html) {
  const page = new DOMParser().parseFromString(html, "text/html").body;
  for (const el of page.querySelectorAll("td, th")) el.append(", ");
  for (const el of page.querySelectorAll(
    "p, li, ul, ol, h1, h2, h3, h4, tr, pre, blockquote, br",
  )) {
    el.before("\n");
    el.after("\n");
  }
  return page.textContent
    .split("\n")
    .map((line) =>
      line
        .replace(/\s+/g, " ")
        .replace(/[\s,]+$/, "")
        .trim(),
    )
    .filter((line) => /[\p{L}\p{N}]/u.test(line));
}
const quietTime = 2 * 60 * 1000;
const mac = api.system.startsWith("darwin");
// What getUserMedia says went wrong, in words that help.
const refusals = {
  NotAllowedError: mac
    ? "RayJobPrep may not use the microphone. Allow it in System Settings > Privacy & Security > Microphone, then reopen RayJobPrep."
    : "RayJobPrep may not use the microphone. Allow desktop apps in Windows Settings > Privacy & security > Microphone.",
  NotFoundError: "No microphone found. Connect one and try again.",
  NotReadableError:
    "Couldn’t use the microphone. Another program may be using it.",
};

// "late" gets words that arrive after a dialog was closed, and "back" opens it
// again once the speech model is there. Both get the name of the box.
export function createVoice({ markdown, late, back }) {
  let model = { ready: false, size: 0 };
  const known = api.speech().then((found) => (model = found));
  const megabytes = () => (model.size / 1e6).toFixed(1) + " MB";

  // The model takes a second to load and much memory, so it stays for a while.
  let engine, idle;
  function rest() {
    clearTimeout(idle);
    engine?.worker.terminate();
    engine = undefined;
  }
  function wake() {
    clearTimeout(idle);
    if (engine) return engine;
    const worker = new Worker("voice-worker.js", { type: "module" }),
      waiting = [];
    worker.onmessage = ({ data: { text, error } }) => {
      const [done, fail] = waiting.shift();
      if (error) fail(Error(error));
      else done(text);
    };
    worker.onerror = () => {
      for (const [, fail] of waiting.splice(0)) fail(Error("Worker failed"));
    };
    const ask = (message, move) =>
      new Promise((...settle) => {
        waiting.push(settle);
        worker.postMessage(message, move);
      });
    const ready = api.speechLoad().then(({ files, error }) => {
      if (error) throw Object.assign(Error(error), { plain: true });
      return ask(
        { files },
        Object.values(files).map((file) => file.buffer),
      );
    });
    return (engine = { worker, ask, ready });
  }

  // What is being dictated: the box it goes to, and how far it is.
  let take = null;
  // A box in a dialog has its name in data-speech. Others are named by draft.
  const inDialog = (name) =>
    dialog.open &&
    [...dialog.querySelectorAll("[data-speech]")].find(
      (el) => el.dataset.speech === name,
    );
  const boxOf = (t) =>
    data === t.store &&
    (t.dialog
      ? inDialog(t.name)
      : [...main.querySelectorAll("#reply textarea, #story [name=text]")].find(
          (el) => draftName(el) === t.name,
        ));
  const join = (text, more) =>
    text.trim()
      ? text.trimEnd() + (/\n\s*$/.test(text) ? "\n" : " ") + more
      : more;
  function write(t, text) {
    if (t.dropped || !/[\p{L}\p{N}]/u.test(text)) return;
    // The page may have been drawn again since, so look for the box each time.
    const box = boxOf(t);
    if (box) {
      const { value, selectionStart: from, selectionEnd: to } = box;
      const editing = document.activeElement === box && from < value.length;
      box.value = join(value, text);
      if (editing) box.setSelectionRange(from, to);
      else box.scrollTop = box.scrollHeight;
      // Saves the draft, as typing does.
      box.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    if (t.dialog) return late(t.name, (now) => join(now, text));
    // Someone who left the page still finds their last words in the box.
    const [kind, id] = t.name.split(":"),
      { history, stories = [] } = t.store;
    const record = (kind === "reply" ? history : stories).find(
      (x) => x.id === id,
    );
    if (!record && id !== "new") return;
    const drafts = (t.store.drafts ??= {});
    drafts[t.name] = join(
      drafts[t.name] ?? (kind === "story" && record?.text) ?? "",
      text,
    );
    save();
  }
  function release(t) {
    for (const track of t?.stream?.getTracks() ?? []) track.stop();
    t?.context?.close();
    if (t) t.stream = t.context = null;
  }
  function fail(t, e) {
    if (t.dropped) return;
    drop();
    rest();
    problem(
      e.plain
        ? e.message
        : "Couldn’t turn speech into text. What was added before is still in the box.",
    );
    if (e.plain) api.speech().then((found) => (model = found));
  }
  // Forgets what has not been turned into text yet.
  function drop() {
    if (!take) return;
    take.dropped = true;
    release(take);
    take = null;
    draw();
  }
  async function stop(news) {
    const t = take;
    if (!t || t.stage === "finishing") return;
    if (t.stage === "starting") return drop();
    release(t);
    t.stage = "finishing";
    t.split.end();
    draw();
    if (news) toast(news);
    await t.work;
    if (take !== t) return;
    take = null;
    draw();
    clearTimeout(idle);
    idle = setTimeout(rest, 5 * 60 * 1000);
  }
  async function begin(box) {
    hush();
    const t = (take = {
      ...{ name: box.dataset.speech ?? draftName(box), store: data },
      ...{ stage: "starting", dialog: !!box.dataset.speech },
      ...{ since: Date.now(), heard: Date.now(), work: Promise.resolve() },
    });
    draw();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      t.stream = stream;
      if (take !== t) return release(t);
      const [track] = stream.getAudioTracks();
      track.onended = () =>
        stop(
          "The microphone was disconnected. What you said until then is kept.",
        );
      const context = (t.context = new AudioContext({ sampleRate: rate }));
      await context.audioWorklet.addModule("voice-capture.js");
      if (take !== t) return release(t);
      const node = new AudioWorkletNode(context, "capture", {
        numberOfOutputs: 0,
      });
      node.port.onmessage = (e) => listen(t, e.data);
      context.createMediaStreamSource(stream).connect(node);
    } catch (e) {
      release(t);
      if (take !== t) return;
      take = null;
      draw();
      return problem(
        refusals[e.name] ??
          "Couldn’t start the microphone. Check your sound settings and try again.",
      );
    }
    t.split = splitter((audio) => {
      t.work = t.work.then(async () => {
        if (t.dropped) return;
        try {
          const { ready, ask } = wake();
          await ready;
          write(t, await ask({ audio }, [audio.buffer]));
        } catch (e) {
          fail(t, e);
        }
      });
    });
    Object.assign(t, { stage: "listening", since: Date.now() });
    draw();
    // Speech waits for the model, so nobody has to.
    wake().ready.catch((e) => fail(t, e));
  }
  function listen(t, block) {
    if (take !== t || t.stage !== "listening") return;
    // A dialog can close, or another can take its place, without the page being
    // drawn. The microphone must not stay on for a box nobody sees.
    if (t.dialog && !boxOf(t))
      return stop("Stopped listening. What you said is kept.");
    const { level, voice } = t.split.add(block);
    if (voice) t.heard = Date.now();
    if (Date.now() - t.heard > quietTime)
      return stop("Stopped listening after two minutes of silence.");
    const meter = document.querySelector(".voice .meter i");
    // Loudness is heard in steps of ten times, so show it that way.
    const loud = Math.max(0, Math.min(1, 1 + Math.log10(level || 1e-9) / 2.5));
    if (meter) meter.style.width = Math.round(loud * 100) + "%";
  }

  // The controls under a text box, by the name of its draft.
  function inside(name, short) {
    const stage = take?.store === data && take.name === name && take.stage;
    if (stage === "finishing")
      return '<span class="spin"></span><small>Adding your last words…</small>';
    if (stage)
      return `${btn("voice", "Stop", "square")}<span class="meter" aria-hidden="true"><i></i></span><time data-since="${take.since}">0:00</time><small>${stage === "starting" ? "Starting the microphone…" : "Listening. Text appears when you pause."}</small>`;
    return short
      ? btn("voice", "Speak", "mic", "link")
      : `${btn("voice", "Speak", "mic")}<small>English only. Turned into text on this computer.</small>`;
  }
  // A short one leaves out the explanation, where there are several.
  const bar = (name, short = false) =>
    `<div class="voice" data-for="${esc(name)}" ${short ? "data-short" : ""}>${inside(name, short)}</div>`;
  function draw() {
    for (const el of document.querySelectorAll(".voice")) {
      const focused = el.contains(document.activeElement);
      el.innerHTML = inside(el.dataset.for, "short" in el.dataset);
      if (focused) (el.querySelector("button") ?? main).focus();
    }
    for (const el of document.querySelectorAll("[data-read]"))
      el.innerHTML = readLabel(el.dataset.read);
    tick();
  }

  // The download only starts from this dialog.
  let then = null;
  function consent(error) {
    modal(
      "Turn speech into text?",
      (error ? `<p class="late">${esc(error)}</p>` : "") +
        `<p>This needs a speech model on this computer, called Moonshine Base. It is a download of <b>${megabytes()}</b> from Hugging Face (huggingface.co), a public site for AI models. You need it once.</p><p>What you say stays on this computer. The sound is never saved or sent. Only the text goes in the box, for you to check before you save or send it.</p><p>It understands English only. Hugging Face sees your IP address, as any website does. Delete the model at any time in <b>Local data</b>.</p>`,
      download,
      "Download " + megabytes(),
    );
  }
  async function download() {
    const form = dialog.querySelector("form");
    form.querySelector(".body").innerHTML =
      '<p role="status">Downloading the speech model. Closing this window cancels it.</p><div class="row download"><span class="meter" role="progressbar" aria-label="Download" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i style="width:0"></i></span><span>0%</span></div>';
    form.querySelector("footer .primary").remove();
    form.onsubmit = (e) => e.preventDefault();
    const cancel = () => api.speechCancel();
    dialog.addEventListener("close", cancel, { once: true });
    const result = await api.speechGet().catch(() => ({
      error: "Couldn’t save the speech model. Check your free disk space.",
    }));
    dialog.removeEventListener("close", cancel);
    model = await api.speech();
    if (result.stopped) return toast("Download canceled. Nothing was kept.");
    // Another dialog may have taken its place.
    const open = dialog.open && form.isConnected;
    if (result.error)
      return open ? consent(result.error) : problem(result.error);
    if (open) {
      await closed();
      if (then) back(then);
    }
    toast("Ready. Choose Speak to start.");
  }
  api.onSpeech((part) => {
    const row = $("dialog .download");
    // Nobody can see or cancel it any more.
    if (!row) return api.speechCancel();
    const percent = Math.floor(part * 100);
    row.querySelector("i").style.width = percent + "%";
    row.querySelector(".meter").ariaValueNow = percent;
    row.lastElementChild.textContent = percent + "%";
  });
  const setting = (row) =>
    row(
      "Speech to text",
      model.ready
        ? `The speech model uses ${megabytes()}. Sound never leaves this computer and is never saved.`
        : "Choose Speak beside a story, a reply or an application question to set it up. Sound never leaves this computer.",
      model.ready
        ? btn("speech-remove", "Delete speech model", "trash")
        : btn("speech-get", "Set up", "mic"),
    );

  // Only voices on this computer. Others would send the text to a server.
  let reading = null;
  const voices = () =>
    speechSynthesis.getVoices().filter((voice) => voice.localService);
  const voiceless = () =>
    document.documentElement.classList.toggle("voiceless", !voices().length);
  speechSynthesis.addEventListener("voiceschanged", voiceless);
  voiceless();
  function hush() {
    if (!reading) return;
    reading = null;
    speechSynthesis.cancel();
    draw();
  }
  function read(s, i) {
    hush();
    const list = voices(),
      english = list.filter((voice) => voice.lang.startsWith("en")),
      voice = english.find((v) => v.default) ?? english[0] ?? list[0];
    const lines = plain(markdown(s.messages[i].content));
    if (!voice || !lines.length) return;
    const mine = (reading = { name: s.id + ":" + i, session: s });
    // Keep them, or the browser may forget them before they finish.
    mine.lines = lines.map((line) => {
      const words = new SpeechSynthesisUtterance(line);
      words.voice = voice;
      words.lang = voice.lang;
      speechSynthesis.speak(words);
      return words;
    });
    mine.lines.at(-1).onend = mine.lines.at(-1).onerror = () => {
      if (reading !== mine) return;
      reading = null;
      draw();
    };
    draw();
  }
  const readLabel = (name) => {
    const on = reading?.name === name;
    return btn(
      "read:" + name.split(":")[1],
      on ? "Stop reading" : "Read aloud",
      on ? "volume-x" : "volume-2",
      "link",
    );
  };
  const reader = (s, i) =>
    `<span class="aloud" data-read="${s.id}:${i}">${readLabel(s.id + ":" + i)}</span>`;
  const option = () =>
    `<label class="check aloud"><input type="checkbox" id="read-aloud" ${state.prefs.readAloud ? "checked" : ""}>Read questions aloud</label>`;

  // After every drawing of the page: stop what belongs to a page that is gone,
  // and read a question that has just arrived.
  let asked = null;
  function follow() {
    if (take && !boxOf(take))
      stop("Stopped listening. What you said is kept in the box.");
    if (reading && reading.session !== session) hush();
    const answered = asked;
    asked = session && running.has(session.id) ? session : null;
    const end = session?.messages.length - 1;
    if (
      answered &&
      answered === session &&
      !asked &&
      session.index === 2 &&
      session.messages[end].role === "assistant" &&
      state.prefs.readAloud &&
      !take
    )
      read(session, end);
  }
  // Sending or saving now would leave out the last words.
  function hold(e) {
    if (!take || take.stage === "starting") return;
    const form = boxOf(take)?.form;
    const button = e.target.closest("[data-do]")?.dataset.do;
    if (!form || !form.contains(e.target)) return;
    if (button === "story-discard") return drop();
    if (e.type === "click" && !/^(story-score$|assist-answer)/.test(button))
      return;
    e.preventDefault();
    e.stopPropagation();
    stop("Adding your last words. Check the text, then choose it again.");
  }
  document.addEventListener("submit", hold, true);
  document.addEventListener("click", hold, true);
  document.addEventListener("change", (e) => {
    if (e.target.id !== "read-aloud") return;
    state.prefs.readAloud = e.target.checked;
    if (!e.target.checked) hush();
    save();
  });
  window.addEventListener("beforeunload", () => {
    release(take);
    speechSynthesis.cancel();
  });
  on({
    async voice(k, id, button) {
      const name = button.closest(".voice").dataset.for,
        box =
          inDialog(name) ||
          button.closest("form").querySelector("[name=text], [name=answer]");
      // Speaking moves to another box after the last words are in this one.
      const same = take?.name === name;
      if (take) await stop();
      if (same) return;
      await known;
      then = box.dataset.speech ?? null;
      if (!model.ready) return consent();
      if (box.isConnected && !take) begin(box);
    },
    async "speech-get"() {
      await known;
      then = null;
      consent();
    },
    async "speech-remove"() {
      drop();
      rest();
      await api.speechRemove();
      model = await api.speech();
      dialog.close();
      toast("Speech model deleted");
    },
    read(k) {
      if (reading?.name === session.id + ":" + k) return hush();
      // The microphone would hear it.
      if (take) return problem("Stop speaking before you have it read aloud.");
      read(session, Number(k));
    },
  });
  return { bar, follow, option, reader, setting };
}
