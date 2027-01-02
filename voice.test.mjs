// Speaking and reading aloud: the download, the microphone and where text lands.
// The model and the voice are stand-ins. Chromium plays a file as the microphone.
import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-voice-"));
const bin = path.join(tmp, "bin"),
  go = path.join(tmp, "go"),
  log = path.join(tmp, "requests.jsonl"),
  wav = path.join(tmp, "speech.wav");
fs.mkdirSync(bin);
// Answers once the file "go" exists, and removes it.
fs.writeFileSync(
  path.join(bin, "fake.cjs"),
  `const fs=require("fs");const a=process.argv.slice(2).join(" ");
const say=(v)=>console.log(JSON.stringify(v));
if(a==="auth status")say({loggedIn:true});
else if(a.includes("--chrome")){
// One form, filled in, with questions left for the person.
const tool=(id,name,input,text)=>{say({type:"assistant",message:{content:[{type:"tool_use",id,name:"mcp__claude-in-chrome__"+name,input}]}});
say({type:"user",message:{content:[{type:"tool_result",tool_use_id:id,content:[{type:"text",text}]}]}})};
process.stdin.once("data",()=>{tool("1","list_connected_browsers",{},JSON.stringify([{deviceId:"here",name:"Browser 1",isLocal:true}]));
tool("2","select_browser",{deviceId:"here"},"Selected");
const ask=(question,more)=>({question,options:[],required:false,long:false,...more});
say({type:"result",is_error:false,result:JSON.stringify({status:"ready",fields:[],agreed:[],missing:[ask("Working hours?"),ask("Best result?",{long:true}),ask("On call?",{options:["Yes","No"]})]})})})}
else if(a.startsWith("-p")){const input=fs.readFileSync(0,"utf8");
// Has no suggestions for the questions on a form.
if(input.includes('"questions":')){say({type:"result",is_error:false,result:'{"answers":[]}'});process.exit()}
fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(input)+"\\n");
const timer=setInterval(()=>{if(!fs.existsSync(${JSON.stringify(go)}))return;clearInterval(timer);fs.rmSync(${JSON.stringify(go)});
say({type:"result",is_error:false,result:"**Question.** Why \`Go\`?\\n\\n- Be *brief*"})},50)}`,
);
const windows = process.platform === "win32";
const fake = `"${process.execPath}" "${path.join(bin, "fake.cjs")}"`;
fs.writeFileSync(
  path.join(bin, "claude" + (windows ? ".cmd" : "")),
  windows ? `@${fake} %*\r\n` : `#!/bin/sh\nexec ${fake} "$@"\n`,
  { mode: 0o755 },
);
// Half a second of something like a voice, then a pause, over and over.
{
  const rate = 48000,
    sound = Buffer.alloc(rate * 1.8 * 2);
  for (let i = 0; i < rate * 0.6; i++) {
    const t = i / rate,
      pitch = 140 + 30 * Math.sin(t * 9);
    let v = 0;
    for (let n = 1; n < 12; n++) v += Math.sin(2 * Math.PI * pitch * n * t) / n;
    v *= 0.5 + 0.5 * Math.sin(2 * Math.PI * 5 * t);
    sound.writeInt16LE(Math.round(v * 9000), i * 2);
  }
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + sound.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(sound.length, 40);
  fs.writeFileSync(wav, Buffer.concat([head, sound]));
}
let mode = "good",
  asked = 0;
const names = ["encoder", "decoder", "tokenizer"];
const body = (name) => Buffer.from(name.repeat(2000));
const server = http.createServer((request, response) => {
  asked++;
  const name = request.url.slice(1),
    bytes = body(name);
  if (mode === "bad" && name === "decoder") bytes[5]++;
  if (mode === "slow" && name === "decoder")
    return response.write(bytes.subarray(0, 100));
  response.end(bytes);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const source = {
  base: `http://127.0.0.1:${server.address().port}/`,
  files: names.map((name) => ({
    ...{ name, from: name, size: body(name).length },
    sha256: createHash("sha256").update(body(name)).digest("hex"),
  })),
};
fs.writeFileSync(
  path.join(tmp, "workspace.json"),
  JSON.stringify({
    config: { provider: "Claude Code", model: "" },
    real: {
      jobs: [
        {
          ...{ id: crypto.randomUUID(), name: "Engineer", company: "Globex" },
          ...{ status: "Saved", date: "2026-12-01", due: "", next: "" },
          ...{ notes: "Maps", channel: "https://jobs.example.com/1" },
        },
      ],
      ...{ people: [], history: [], drafts: {}, profile: "" },
      ...{ resume: "CV", target: "Backend Engineer" },
    },
  }),
);
const errors = [];
const app = await _electron.launch({
  args: [
    ".",
    "--user-data-dir=" + tmp,
    "--use-mock-keychain",
    // A Mac's sandbox keeps Chrome from reading the stand-in's sound file, and
    // the microphone is then silent. Only this test runs without it.
    ...(process.platform === "darwin" ? ["--no-sandbox"] : []),
    "--use-fake-device-for-media-stream",
    "--use-file-for-fake-audio-capture=" + wav,
  ],
  env: {
    ...process.env,
    USERPROFILE: tmp,
    HOME: tmp,
    PATH: bin + path.delimiter + process.env.PATH,
    RAY_TEST_SPEECH: JSON.stringify(source),
  },
});
try {
  const p = await app.firstWindow();
  p.setDefaultTimeout(15000);
  await p.setViewportSize({ width: 1340, height: 880 });
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await p.waitForSelector("nav .active");
  // Stand-ins for the model and the voice, and a record of every microphone.
  await p.evaluate(() => {
    let phrases = 0;
    window.Worker = class {
      postMessage({ audio }) {
        const text = audio ? `Phrase ${++phrases}.` : "";
        setTimeout(() => this.onmessage({ data: { text } }), 100);
      }
      terminate() {}
    };
    window.tracks = [];
    const media = navigator.mediaDevices,
      real = media.getUserMedia.bind(media);
    media.getUserMedia = async (want) => {
      if (window.refuse) throw new DOMException("", window.refuse);
      const stream = await real(want);
      tracks.push(...stream.getTracks());
      return stream;
    };
    window.spoken = [];
    window.canceled = 0;
    window.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };
    const voice = (name, localService) => ({
      name,
      lang: "en-US",
      localService,
    });
    window.voices = [voice("Cloud", false)];
    speechSynthesis.getVoices = () => window.voices;
    speechSynthesis.speak = (x) => spoken.push([x.voice.name, x.text]);
    speechSynthesis.cancel = () => canceled++;
    window.localVoice = () => {
      voices.push(voice("Local", true));
      speechSynthesis.dispatchEvent(new Event("voiceschanged"));
    };
    speechSynthesis.dispatchEvent(new Event("voiceschanged"));
  });
  const click = (s) => p.locator(`[data-do="${s}"]`).first().click();
  const story = p.locator("#story [name=text]"),
    reply = p.locator("#reply textarea");
  const phrases = (box, n) =>
    p.waitForFunction(
      ([id, n]) =>
        (document.querySelector(id)?.value.match(/Phrase \d+\./g) ?? [])
          .length >= n,
      [box === story ? "#story [name=text]" : "#reply textarea", n],
    );
  const live = () =>
    p.evaluate(() => tracks.filter((t) => t.readyState === "live").length);
  const idle = () => p.locator(".voice button", { hasText: "Speak" }).waitFor();
  const left = () =>
    fs.readdirSync(tmp).filter((name) => name.startsWith("speech-model"));
  const real = () => p.evaluate(() => api.load().then((v) => v.current.real));
  const says = (text) => p.locator("output", { hasText: text }).waitFor();

  // Only sound, never a camera or the screen.
  const ask = (want) =>
    p.evaluate(
      (want) =>
        navigator.mediaDevices.getUserMedia(want).then(
          (stream) => stream.getTracks().forEach((t) => t.stop()) ?? "allowed",
          (e) => e.name,
        ),
      want,
    );
  assert.equal(await ask({ audio: true }), "allowed");
  assert.equal(await ask({ video: true }), "NotAllowedError");
  assert.equal(await ask({ audio: true, video: true }), "NotAllowedError");
  const desktop = { mandatory: { chromeMediaSource: "desktop" } };
  assert.equal(
    await ask({ audio: desktop, video: desktop }),
    "NotAllowedError",
  );
  assert.equal(
    await p.evaluate(() =>
      navigator.mediaDevices.getDisplayMedia().then(
        () => "allowed",
        () => "refused",
      ),
    ),
    "refused",
  );

  // Nothing is downloaded, and no microphone starts, before the person agrees.
  await p.evaluate(() => (tracks.length = 0));
  await click("nav:Stories");
  await click("story:new");
  await story.fill("Typed first.");
  await click("voice");
  const box = p.locator("dialog");
  await box.getByText("Hugging Face (huggingface.co)").waitFor();
  assert.match(await box.innerText(), /0\.0 MB[\s\S]*never saved or sent/);
  await click("close");
  assert.equal(asked, 0);
  assert.equal(await p.evaluate(() => tracks.length), 0);

  // A changed file is refused, and nothing of it stays.
  mode = "bad";
  await click("voice");
  await box.locator(".primary").click();
  await box.getByText("was not the one RayJobPrep expects").waitFor();
  assert.deepEqual(left(), []);
  // Closing the dialog cancels.
  mode = "slow";
  await box.locator(".primary").click();
  await box.locator("[role=progressbar][aria-valuenow='30']").waitFor();
  assert.deepEqual(left(), ["speech-model.part"]);
  await box.locator("footer [data-do=close]").click();
  await says("Download canceled");
  assert.deepEqual(left(), []);
  mode = "good";
  await click("voice");
  await box.locator(".primary").click();
  await says("Ready. Choose Speak");
  assert.deepEqual(left(), ["speech-model"]);
  assert.equal(await live(), 0);

  // What is said goes after what is there, and is kept as a draft only.
  await click("voice");
  await phrases(story, 2);
  assert.equal(await live(), 1);
  assert.match(
    await story.inputValue(),
    /^Typed first\. Phrase 1\. Phrase 2\./,
  );
  // Saving while speaking adds the last words first, and waits for the person.
  await p.locator("#story [name=title]").fill("The importer");
  await p.locator("#story footer .primary").click();
  assert.equal(await live(), 0);
  await idle();
  assert.equal((await real()).stories, undefined);
  const told = await story.inputValue();
  await p.locator("#story footer .primary").click();
  await says("Story saved");
  assert.equal((await real()).stories[0].text, told);

  // Leaving the page stops the microphone, and the words are still there.
  const { id } = (await real()).stories[0];
  await click("voice");
  await p.waitForFunction(
    (told) => document.querySelector("#story [name=text]").value !== told,
    told,
  );
  await click("nav:Overview");
  assert.equal(await live(), 0);
  await says("Stopped listening");
  await click("nav:Stories");
  await click("story:" + id);
  await idle();
  assert.ok((await story.inputValue()).startsWith(told + " Phrase"));
  assert.equal((await real()).stories[0].text, told);

  // Problems with the microphone are explained.
  for (const [name, text] of [
    ["NotFoundError", "No microphone found"],
    ["NotAllowedError", "may not use the microphone"],
  ]) {
    await p.evaluate((name) => (window.refuse = name), name);
    await click("voice");
    await says(text);
    await idle();
  }
  await p.evaluate(() => (window.refuse = ""));
  await click("voice");
  await p.locator(".voice", { hasText: "Listening" }).waitFor();
  await p.evaluate(() => tracks.at(-1).dispatchEvent(new Event("ended")));
  await says("The microphone was disconnected");
  assert.equal(await live(), 0);
  await idle();

  // Questions at the final check of an application can be spoken as well.
  await click("nav:Apply");
  await p.locator('[data-job="all"]').check();
  await click("hub-apply");
  // Asks for the Chrome extensions only on a computer that lacks them.
  await box.getByText(/^(One thing before|Send this to Globex)/).waitFor();
  if (await box.getByText("One thing before").count())
    await box.locator(".primary").click();
  await box.getByText("Send this to Globex?").waitFor();
  const speak = (name) =>
    box.locator(`.voice[data-for$=":${name}"] button`).click();
  const field = (name) => box.locator(`[name=${name}]`);
  const heard = (name) =>
    p.waitForFunction(
      (name) =>
        /Phrase/.test(document.querySelector(`dialog [name=${name}]`).value),
      name,
    );
  // The notes, and each answer in words. A choice has no Speak button.
  assert.equal(await box.locator(".voice").count(), 3);
  await field("notes").fill("Pacific time.");
  await speak("notes");
  await heard("notes");
  assert.match(await field("notes").inputValue(), /^Pacific time\. Phrase/);
  // Speak on another question moves there. Only one microphone is on.
  await speak("m0");
  await heard("m0");
  assert.equal(await live(), 1);
  // Sending waits for the last words.
  await box.locator("footer .primary").click();
  await says("Adding your last words");
  assert.equal(await live(), 0);
  await p.waitForFunction(
    () =>
      [...document.querySelectorAll("dialog .voice button")].filter(
        (el) => el.textContent === "Speak",
      ).length === 3,
  );
  assert.ok(await box.getByText("Send this to Globex?").isVisible());
  // Closing stops the microphone, and everything is still there.
  await speak("m1");
  await heard("m1");
  await click("close");
  await says("Stopped listening");
  assert.equal(await live(), 0);
  await click("assist-review");
  for (const name of ["notes", "m0", "m1"])
    assert.match(await field(name).inputValue(), /Phrase/, name);
  await click("close");
  await click("assist-stop");

  // Reading aloud needs a voice on this computer.
  await click("nav:AI tools");
  await click("agent:2");
  assert.ok(await p.locator("#read-aloud").isHidden());
  await p.evaluate(() => localVoice());
  await p.locator("#read-aloud").check();
  await p.locator("#run .primary").click();
  // Speaking goes on while the answer arrives and the page is drawn again.
  await p.locator(".pending").waitFor();
  await click("voice");
  await phrases(reply, 1);
  await p.evaluate(
    () => (document.querySelector("#reply textarea").old = true),
  );
  fs.writeFileSync(go, "");
  await p.locator("article", { hasText: "Question." }).waitFor();
  assert.ok(!(await reply.evaluate((el) => el.old)));
  const before = (await reply.inputValue()).match(/Phrase/g).length;
  await phrases(reply, before + 1);
  assert.equal(await live(), 1);
  // It was not read into the open microphone.
  assert.deepEqual(await p.evaluate(() => spoken), []);
  await p.locator("#reply .primary").click();
  await idle();
  assert.equal(fs.readFileSync(log, "utf8").trim().split("\n").length, 1);
  const said = await reply.inputValue();
  await p.locator("#reply .primary").click();
  await p.locator(".said", { hasText: said }).waitFor();
  fs.writeFileSync(go, "");
  await p.waitForFunction(() => spoken.length);
  assert.deepEqual(await p.evaluate(() => spoken), [
    ["Local", "Question. Why Go?"],
    ["Local", "Be brief"],
  ]);
  assert.match(
    JSON.parse(fs.readFileSync(log, "utf8").trim().split("\n")[1]),
    /User: Phrase \d/,
  );
  // Starting to speak stops the reading.
  await p.getByText("Stop reading").waitFor();
  const canceled = await p.evaluate(() => window.canceled);
  await click("voice");
  await p.locator(".voice", { hasText: "Listening" }).waitFor();
  assert.ok((await p.evaluate(() => window.canceled)) > canceled);
  assert.equal(await p.getByText("Stop reading").count(), 0);
  assert.equal(
    await p.evaluate(() => api.load().then((v) => v.current.prefs.readAloud)),
    true,
  );
  for (const width of [400, 360]) {
    await p.setViewportSize({ width, height: 800 });
    assert.ok(
      await p
        .locator("main")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
      "overflows at " + width,
    );
  }
  await p.setViewportSize({ width: 1340, height: 880 });

  // Deleting the model stops everything, and asks again next time.
  await click("backup");
  await click("speech-remove");
  await says("Speech model deleted");
  assert.equal(await live(), 0);
  assert.deepEqual(left(), []);
  await click("voice");
  await box.getByText("Hugging Face (huggingface.co)").waitFor();

  // Long speech without a pause is cut, and short noises are ignored.
  assert.deepEqual(
    await p.evaluate(async () => {
      const { splitter } = await import("./voice.js");
      const lengths = [];
      const split = splitter((audio) => lengths.push(audio.length / 16000));
      const play = (seconds, level) => {
        for (let i = 0; i < seconds * 31.25; i++)
          split.add(new Float32Array(512).fill(level));
      };
      play(1, 0.001);
      play(0.1, 0.3);
      play(2, 0.001);
      const clicks = lengths.length;
      play(40, 0.3);
      split.end();
      return [clicks, lengths.length, lengths.every((n) => n <= 25)];
    }),
    [0, 2, true],
  );
  assert.deepEqual(errors, []);
  console.log("Voice tests passed");
} finally {
  await app.close();
  server.closeAllConnections();
  server.close();
}
