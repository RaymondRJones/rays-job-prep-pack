// Applies to a local employer form in real Chrome, with a stand-in for Simplify.
import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ray-apply-"));
const bin = path.join(tmp, "bin");
const log = path.join(tmp, "requests.jsonl");
fs.mkdirSync(bin);
fs.writeFileSync(
  path.join(bin, "fake.cjs"),
  `const fs=require("fs");const a=process.argv.slice(2).join(" ");
if(a==="auth status")console.log(JSON.stringify({loggedIn:true}));
else if(a.startsWith("-p")){const input=fs.readFileSync(0,"utf8");fs.appendFileSync(${JSON.stringify(log)},input+"\\n");
const qs=JSON.parse(input).questions;
const say={"Years of Python":"Lots","Preferred name":"Ray","Why do you want this role?":"I have built pricing systems."};
console.log(JSON.stringify({type:"result",is_error:false,result:"Here you go: "+JSON.stringify(qs.map(q=>({key:q.key,answer:say[q.question]||"",basis:"Resume"})))}))}`,
);
const windows = process.platform === "win32";
const fake = `"${process.execPath}" "${path.join(bin, "fake.cjs")}"`;
fs.writeFileSync(
  path.join(bin, "claude" + (windows ? ".cmd" : "")),
  windows ? `@${fake} %*\r\n` : `#!/bin/sh\nexec ${fake} "$@"\n`,
  { mode: 0o755 },
);

const sent = [];
let autofills = 0,
  release;
const combo = (id, label, options) =>
  `<label id="${id}-label" for="${id}">${label}*</label><div class="select__control"><span class="shown">Select...</span><input id="${id}" role="combobox" aria-labelledby="${id}-label" aria-required="true"></div><div class="menu" hidden>${options.map((o) => `<div role="option">${o}</div>`).join("")}</div>`;
const form = (company) => `<!doctype html><title>${company}</title>
<h1>Engineer</h1><form id="f" method="post">
<label for="n">Full name*</label><input id="n" name="n" required>
<label for="e">Email*</label><input id="e" name="e" required>
<label>Preferred name*<input name="preferred" required></label>
<label for="y">Years of Python*</label><select id="y" name="y" required><option value="">Select</option><option>1-3</option><option>4+</option></select>
${combo("s", "Will you require sponsorship?", ["Yes", "No"])}<input type="hidden" name="s">
${company === "Acme" ? '<label for="w">Why do you want this role?*</label><textarea id="w" name="w" required></textarea>' : ""}
${company === "Acme" ? combo("c", "City", ["Springfield, IL", "Springfield, MA"]) + '<input type="hidden" name="c">' : ""}
<label for="p">Pronouns*</label><input id="p" name="p" required>
<div role="group" aria-labelledby="r-label"><div id="r-label">Resume/CV*</div><input id="r" type="file" name="r" required><p>Accepted file types: pdf, doc</p></div>
<label for="g">GitHub</label><input id="g" name="g">
<input name="trap" aria-label="Leave this empty" style="position:absolute;left:-9999px">
<button>Submit application</button></form>
<div class="simplify-jobs-shadow-root"></div>
<script>
for(const input of document.querySelectorAll("[role=combobox]")){
const box=input.parentElement,menu=box.nextElementSibling;
// The city list only appears while typing.
input.onclick=()=>{menu.hidden=input.id==="c"};
input.oninput=()=>{menu.hidden=!input.value};
input.onkeydown=(e)=>{if(e.key==="Escape")menu.hidden=true};
for(const o of menu.children)o.onclick=()=>{box.querySelector(".shown").textContent=o.textContent;document.querySelector("[name="+input.id+"]").value=o.textContent;input.value="";menu.hidden=true};}
const root=document.querySelector(".simplify-jobs-shadow-root").attachShadow({mode:"open"});
root.innerHTML="<button>Autofill</button><button>Continue</button><button id=go>Autofill with Simplify</button>";
root.querySelector("#go").onclick=()=>{fetch("/autofilled");setTimeout(()=>{n.value="Raymond Test";e.value="ray@example.com";
const d=new DataTransfer();d.items.add(new File(["cv"],"Ray_resume.pdf"));r.files=d.files},300)};
document.querySelector("#f").onsubmit=async(ev)=>{ev.preventDefault();
const body=Object.fromEntries([...new FormData(ev.target)].map(([k,v])=>[k,v.name||v]));
const res=await fetch(location.pathname,{method:"POST",body:JSON.stringify(body)});
document.body.innerHTML=await res.text()};
</script>`;
const server = http.createServer(async (req, res) => {
  const company = req.url.slice(1);
  if (req.url === "/autofilled") autofills++;
  if (req.method === "POST") {
    let body = "";
    for await (const chunk of req) body += chunk;
    sent.push({ company, ...JSON.parse(body) });
    if (company === "Slow") await new Promise((done) => (release = done));
    res.setHeader("content-type", "text/html");
    return res.end(
      ["Broken", "Slow"].includes(company)
        ? "<p>Something went wrong.</p>"
        : "<h1>Thank you for applying</h1>",
    );
  }
  res.setHeader("content-type", "text/html");
  res.end(company === "autofilled" ? "" : form(company));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = (company) => `http://127.0.0.1:${server.address().port}/${company}`;

const errors = [];
const app = await _electron.launch({
  args: [".", "--user-data-dir=" + tmp, "--use-mock-keychain"],
  env: {
    ...process.env,
    // Keep the real home folder. Chrome refuses automation without it.
    PATH: bin + path.delimiter + process.env.PATH,
  },
});
try {
  const p = await app.firstWindow();
  // The app waits for slow employer sites. This local form needs a fifth of that.
  await app.evaluate(({ app }) => {
    const { chromium } = process
      .getBuiltinModule("node:module")
      .createRequire(app.getAppPath() + "/app/apply.cjs")(
      "./vendor/playwright-core",
    );
    const launch = chromium.launchPersistentContext;
    chromium.launchPersistentContext = async function (...args) {
      const context = await launch.apply(this, args);
      const page = Object.getPrototypeOf(context.pages()[0]);
      const wait = page.waitForTimeout;
      page.waitForTimeout = function (ms) {
        return wait.call(this, ms / 5);
      };
      chromium.launchPersistentContext = launch;
      return context;
    };
  });
  p.setDefaultTimeout(60000);
  await p.setViewportSize({ width: 1340, height: 880 });
  p.on("pageerror", (e) => errors.push(e.message));
  await p.waitForSelector("nav .active");
  const click = (s) => p.locator(`[data-do="${s}"]`).first().click();
  const fill = (name, v) => p.locator(`dialog [name=${name}]`).fill(v);
  const answer = (label) =>
    p
      .locator(".answer", { hasText: label })
      .locator("input,select,textarea")
      .first();
  const jobs = () =>
    p.evaluate(() => api.load().then((v) => v.current.real.jobs));
  const extension = () =>
    fs.mkdirSync(
      path.join(
        tmp,
        "chrome-profile/Default/Extensions/pbanhockgagggenencehbnadejlgchfc",
      ),
      { recursive: true },
    );
  await click("config");
  await p.locator('[name=provider][value="Claude Code"]').check();
  await p.locator("dialog .primary").click();

  // Applying saves a new role first, then explains the one-time setup.
  await click("nav:Applications");
  const add = async (company) => {
    await click("edit:jobs");
    assert.equal(await p.locator("[name=status]").inputValue(), "Saved");
    await fill("name", "Engineer");
    await fill("company", company);
    await fill("date", "2026-01-02");
    await fill("channel", url(company));
    await p.screenshot({ path: path.join(tmp, "edit.png") });
    await click("apply:jobs");
  };
  await add("Acme");
  await p.getByText("Set up Simplify once").waitFor();
  assert.equal((await jobs()).length, 1);
  extension();
  await p.locator("dialog .primary").click();

  // Autofill starts by itself. Nothing is sent before approval.
  await p.getByText("Review application to Acme").waitFor();
  assert.equal(autofills, 1);
  assert.equal(sent.length, 0);
  assert.equal(await answer("Full name").inputValue(), "Raymond Test");
  assert.equal(await answer("Resume/CV").inputValue(), "Ray_resume.pdf");
  assert.equal(await answer("Preferred name").inputValue(), "Ray");
  assert.match(await answer("Why do you want").inputValue(), /pricing/);
  // Suggestions outside the offered options are dropped, never guessed.
  assert.equal(await answer("Years of Python").inputValue(), "");
  assert.equal(await answer("sponsorship").inputValue(), "");
  assert.equal(await p.getByText("Leave this empty").count(), 0);
  const prompt = fs.readFileSync(log, "utf8");
  assert.ok(!/Pronouns|ray@example/.test(prompt));
  await p.screenshot({ path: path.join(tmp, "review.png") });
  await p.locator("dialog .primary").click();
  assert.equal(sent.length, 0);
  await answer("Years of Python").selectOption("4+");
  await answer("sponsorship").selectOption("No");
  await answer("Pronouns").fill("they/them");
  await p.locator("dialog [name=auto]").check();
  await answer("City").fill("Springfield");
  await p.locator("dialog .primary").click();
  // An inexact city is not submitted. The site's choices are offered instead.
  await p.getByText("Check these answers: City").waitFor();
  assert.equal(sent.length, 0);
  await answer("City").selectOption("Springfield, IL");
  await p.locator("dialog .primary").click();
  await p.getByText("Applied to Acme").waitFor();
  assert.deepEqual(sent, [
    {
      company: "Acme",
      n: "Raymond Test",
      e: "ray@example.com",
      preferred: "Ray",
      y: "4+",
      s: "No",
      c: "Springfield, IL",
      w: "I have built pricing systems.",
      p: "they/them",
      r: "Ray_resume.pdf",
      g: "",
      trap: "",
    },
  ]);
  const [acme] = await jobs();
  assert.equal(acme.status, "Applied");
  assert.notEqual(acme.date, "2026-01-02");
  assert.deepEqual(
    acme.log.map((entry) => entry.status),
    ["Saved", "Applied"],
  );

  // With every answer approved before, the next one needs no review.
  extension();
  await add("Globex");
  await p.getByText("Applied to Globex").waitFor();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].s, "No");

  // Without a confirmation the role stays saved.
  extension();
  await add("Broken");
  await p.getByText("did not confirm").waitFor();
  assert.equal((await jobs())[0].status, "Saved");
  await p.screenshot({ path: path.join(tmp, "stopped.png") });
  await click("close");
  // Overview keeps asking, since only the person knows.
  await click("nav:Overview");
  await p.locator('[data-do^="submitted:"]', { hasText: "Broken" }).waitFor();
  await click("nav:Applications");

  // The row's two buttons sit side by side at any width.
  for (const width of [1340, 400]) {
    await p.setViewportSize({ width, height: 800 });
    const row = p.locator(".line", { hasText: "Broken" });
    const [a, b] = await Promise.all(
      ["apply", "open"].map((name) =>
        row.locator(`[data-do^="${name}:"]`).boundingBox(),
      ),
    );
    assert.equal(a.y, b.y);
    assert.ok(a.x + a.width <= b.x);
    await p.screenshot({ path: path.join(tmp, `list-${width}.png`) });
  }
  await p.setViewportSize({ width: 1340, height: 880 });
  // Changing a saved role to Applied by hand uses today's date.
  await p.locator("button.record", { hasText: "Broken" }).locator("b").click();
  await p.locator('#pane [data-do^="edit:"]').click();
  await p.locator("[name=status]").selectOption("Applied");
  assert.notEqual(await p.locator("[name=date]").inputValue(), "2026-01-02");
  await p.keyboard.press("Escape");

  // Closing the dialog while it is being sent leaves a question, not a role
  // that looks ready to send again.
  extension();
  await add("Slow");
  while (!release) await p.waitForTimeout(50);
  await p.keyboard.press("Escape");
  const slow = async () => (await jobs()).find((x) => x.company === "Slow");
  assert.ok((await slow()).opened);
  await click("nav:Apply");
  assert.equal(await p.locator('[aria-label*="at Slow"]').count(), 0);
  release();
  // Chrome is watched for a confirmation a while longer.
  await p.waitForTimeout(9000);
  assert.ok((await slow()).opened);
  await click("nav:Applications");

  // Several roles run one after another from a single button.
  for (const company of ["Hooli", "Stark"]) {
    await click("edit:jobs");
    await fill("name", "Engineer");
    await fill("company", company);
    await fill("channel", url(company));
    await p.locator("dialog .primary").click();
  }
  await click("nav:Apply");
  await p.getByText("2 of 2 selected").waitFor();
  const before = sent.length;
  await click("hub-apply");
  assert.match(await p.locator("dialog").innerText(), /one after another/);
  assert.equal(sent.length, before);
  extension();
  // Each step can pass too quickly to wait for, so note them as they appear.
  await p.evaluate(() => {
    window.steps = new Set();
    new MutationObserver(() => {
      const [step] =
        document.querySelector("dialog").textContent.match(/Role \d of 2/) ??
        [];
      if (step) window.steps.add(step);
    }).observe(document.querySelector("dialog"), {
      childList: true,
      subtree: true,
    });
    // A busy computer can report that the dialog closed long after it did.
    document.addEventListener(
      "close",
      (e) => {
        if (e.late) return;
        e.stopImmediatePropagation();
        setTimeout(
          () =>
            e.target.dispatchEvent(
              Object.assign(new Event("close"), { late: true }),
            ),
          62,
        );
      },
      true,
    );
  });
  await p.locator("dialog .primary").click();
  await p.getByText("No jobs waiting").waitFor();
  await p.getByText("Applied to Hooli").waitFor();
  assert.deepEqual(
    sent
      .slice(before)
      .map((x) => x.company)
      .sort(),
    ["Hooli", "Stark"],
  );
  assert.deepEqual(await p.evaluate(() => [...window.steps]), [
    "Role 1 of 2",
    "Role 2 of 2",
  ]);
  await click("nav:Profile");
  await click("answers");
  await p.getByText("Acme only").first().waitFor();
  await p.screenshot({ path: path.join(tmp, "answers.png") });
  await click("close");
  // Backups keep answers.
  const current = await p.evaluate(async () => {
    const { validateBackup } = await import("./backup.js");
    const { current } = await api.load();
    validateBackup({ config: current.config, real: current.real });
    return current;
  });
  assert.ok(current.real.answers.length >= 6);
  assert.deepEqual(errors, []);
  console.log("Apply tests passed", tmp);
} catch (e) {
  const p = app.windows()[0];
  console.log(
    await p
      ?.locator("dialog")
      .innerText()
      .catch(() => ""),
    errors,
  );
  throw e;
} finally {
  await app.close();
  server.close();
}
