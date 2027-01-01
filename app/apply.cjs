const fs = require("node:fs"),
  path = require("node:path");
const { chromium } = require("./vendor/playwright-core");

const SIMPLIFY = "pbanhockgagggenencehbnadejlgchfc";
const store = "https://chromewebstore.google.com/detail/" + SIMPLIFY;
const confirmed =
  /thank(s| you) for (applying|your (application|interest))|application (has been |was )?(successfully )?(submitted|received)|(submitted|received) your application/i;

// Runs inside the page. Tags each visible field so it can be found again.
function readForm() {
  const clean = (t) => (t || "").replace(/\s+/g, " ").trim();
  const shown = (el) => {
    const r = el.getBoundingClientRect(),
      s = getComputedStyle(el);
    return (
      r.width > 0 &&
      r.height > 0 &&
      r.right > 0 &&
      r.bottom + scrollY > 0 &&
      s.visibility !== "hidden" &&
      s.opacity !== "0"
    );
  };
  const byId = (ids) =>
    clean(
      (ids || "")
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.innerText)
        .join(" "),
    );
  // A label can wrap its own control, so leave out dropdown options.
  const words = (label) => {
    const copy = label.cloneNode(true);
    for (const el of copy.querySelectorAll("input,select,textarea,button"))
      el.remove();
    return copy.textContent;
  };
  const labelOf = (el) =>
    byId(el.getAttribute("aria-labelledby")) ||
    clean([...(el.labels || [])].map(words).join(" ")) ||
    clean(el.getAttribute("aria-label"));
  const groupOf = (el) => {
    const group = el.closest("fieldset,[role=radiogroup],[role=group]");
    return group
      ? clean(group.querySelector("legend")?.innerText) ||
          byId(group.getAttribute("aria-labelledby")) ||
          clean(group.getAttribute("aria-label"))
      : "";
  };
  const fields = [],
    seen = {},
    radios = new Set();
  const add = (el, type, label, extra) => {
    const required =
      el.required ||
      el.getAttribute("aria-required") === "true" ||
      /\*\s*$/.test(label);
    label = clean(label.replace(/\*/g, "")) || clean(el.placeholder || el.name);
    if (!label) return;
    const name = type + "|" + label;
    seen[name] = (seen[name] || 0) + 1;
    const key = name + "|" + seen[name];
    el.setAttribute("data-rayjobprep", key);
    fields.push({ key, label, type, required, value: "", ...extra });
  };
  for (const el of document.querySelectorAll("input,select,textarea")) {
    el.removeAttribute("data-rayjobprep");
    if (el.disabled || el.getAttribute("aria-hidden") === "true") continue;
    const label = labelOf(el);
    if (el.type === "file") {
      const box = el.closest("[role=group],fieldset") || el.parentElement;
      const name =
        el.files[0]?.name ||
        box.innerText.match(/[^\n]*[\w)-]\.(pdf|docx?|rtf|txt)\b/i)?.[0];
      const group = groupOf(el);
      add(el, "file", group || label, { value: clean(name) });
      if (/\*/.test(group + label)) fields.at(-1).required = true;
    } else if (el.type === "radio") {
      const key = (el.form?.id || "") + "|" + el.name;
      if (radios.has(key)) continue;
      radios.add(key);
      const all = [
        ...document.querySelectorAll(
          `input[type=radio][name="${CSS.escape(el.name)}"]`,
        ),
      ].filter((r) => r.form === el.form);
      if (!all.some((r) => shown(r) || [...r.labels].some(shown))) continue;
      add(el, "radio", groupOf(el) || el.name, {
        options: all.map(labelOf),
        value: labelOf(all.find((r) => r.checked) || document.body),
      });
    } else if (el.type === "checkbox") {
      if (!shown(el) && ![...el.labels].some(shown)) continue;
      const group = groupOf(el);
      add(
        el,
        "checkbox",
        group && group !== label ? group + ": " + label : label,
        {
          options: ["Yes"],
          value: el.checked ? "Yes" : "",
        },
      );
      fields.at(-1).required = el.required;
    } else if (el.tagName === "SELECT") {
      if (!shown(el)) continue;
      const chosen = el.value ? clean(el.selectedOptions[0]?.text) : "";
      add(el, "select", label, {
        options: [...el.options]
          .filter((o) => o.value)
          .map((o) => clean(o.text)),
        value: chosen,
      });
    } else if (el.getAttribute("role") === "combobox") {
      const box = el.closest('[class*="control"]') || el;
      if (!shown(box)) continue;
      const text = clean(box.innerText);
      add(el, "combobox", label, {
        value:
          clean(el.value) ||
          (/^(select|choose|search)\b/i.test(text) ? "" : text),
      });
    } else if (
      shown(el) &&
      !["hidden", "submit", "button", "reset", "image", "search"].includes(
        el.type,
      )
    )
      add(
        el,
        el.type === "password"
          ? "password"
          : el.tagName === "TEXTAREA"
            ? "textarea"
            : "text",
        label,
        { value: el.value.trim() },
      );
  }
  return fields;
}

// Chrome does not allow automation of a person's everyday profile, so the app
// keeps its own. Chrome holds its sign-ins, and only a private pipe controls it.
function applier(dir, findChrome) {
  const profile = path.join(dir, "chrome-profile");
  let context, page;
  const installed = () =>
    fs.existsSync(path.join(profile, "Default", "Extensions", SIMPLIFY));
  async function open(url) {
    if (!context) {
      const executablePath = findChrome();
      if (!executablePath)
        throw Error("Google Chrome was not found. Install it, then try again.");
      context = await chromium.launchPersistentContext(profile, {
        executablePath,
        headless: false,
        chromiumSandbox: true,
        viewport: null,
        // Keep installed extensions and the operating system's cookie encryption.
        ignoreDefaultArgs: [
          "--disable-extensions",
          "--use-mock-keychain",
          "--password-store=basic",
        ],
      });
      context.once("close", () => (context = page = null));
      context.setDefaultTimeout(8000);
    }
    page =
      context.pages().find((p) => p.url() === "about:blank") ||
      (await context.newPage());
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.bringToFront();
  }
  const pause = (ms) => page.waitForTimeout(ms);
  function active() {
    if (!page || page.isClosed())
      throw Error("The application tab was closed. Start again.");
  }
  const quote = (text) => text.replace(/["\\]/g, "\\$&");
  const at = (field) =>
    field.frame.locator(`[data-rayjobprep="${quote(field.key)}"]`);
  async function scan() {
    active();
    const all = [];
    for (const frame of page.frames()) {
      const fields = await frame.evaluate(readForm).catch(() => []);
      // A lone email box is usually a job alert sign-up.
      const form =
        fields.some((f) => f.type === "file") ||
        (fields.length > 2 &&
          fields.some((f) => /e-?mail|first name/i.test(f.label)));
      if (form || fields.some((f) => f.type === "password"))
        all.push({ frame, fields });
    }
    // Use the largest form, such as an employer's embedded application.
    const best = all.sort((a, b) => b.fields.length - a.fields.length)[0];
    return (best?.fields || []).map((f) => ({ ...f, frame: best.frame }));
  }
  const choices = (frame) =>
    frame.locator("[role=option]:visible").allInnerTexts();
  async function readOptions(fields) {
    for (const f of fields.filter((f) => f.type === "combobox").slice(0, 40)) {
      try {
        await at(f).click({ force: true, timeout: 2000 });
        await pause(150);
        const list = (await choices(f.frame)).map((t) => t.trim());
        if (list.length && list.length <= 300) f.options = list;
      } catch {
        // Some lists only load while typing. Those stay free text.
      }
      await page.keyboard.press("Escape");
    }
    return fields;
  }
  const visible = (fields) => fields.map(({ frame, ...f }) => f);
  const locked = (fields) => fields.some((f) => f.type === "password");
  async function autofill() {
    const panel = page.locator(".simplify-jobs-shadow-root");
    const button = panel
      .locator("button")
      .filter({ hasText: /^\s*Autofill with Simplify\s*$/i })
      .first();
    try {
      await button.waitFor({ timeout: 12000 });
    } catch {
      return false;
    }
    const essentials = panel
      .locator("button")
      .filter({ hasText: /^\s*Essentials only\s*$/i })
      .first();
    if (await essentials.isVisible()) await essentials.click();
    await button.click();
    // Simplify does not announce when it is done, so wait until values settle.
    let last = "",
      steady = 0;
    for (let i = 0; i < 45 && steady < 4; i++) {
      await pause(1000);
      const now = JSON.stringify((await scan()).map((f) => f.value));
      steady = now === last && i > 4 ? steady + 1 : 0;
      last = now;
    }
    return true;
  }
  async function result(extra = {}) {
    const fields = await scan();
    if (locked(fields)) return { ...extra, blocked: "signin" };
    if (!fields.length) return { ...extra, blocked: "noform" };
    return { ...extra, fields: visible(await readOptions(fields)) };
  }
  async function start(url) {
    // If this page does not open, the last employer's must not be used instead.
    page = null;
    // Simplify forbids automated access to its own pages.
    if (/(^|\.)simplify\.jobs$/i.test(new URL(url).hostname))
      throw Error("Open this Simplify page in your everyday Chrome instead.");
    await open(url);
    let fields = [];
    for (let i = 0; i < 6 && !fields.length; i++) {
      await pause(1000);
      fields = await scan();
    }
    if (!fields.length) {
      const apply = page
        .locator("a:visible,button:visible")
        .filter({ hasText: /^\s*Apply( now| for this (job|role))?\s*$/i })
        .first();
      if (await apply.count()) {
        const popup = context.waitForEvent("page", { timeout: 4000 });
        popup.catch(() => {});
        await apply.click();
        page = (await popup.catch(() => null)) || page;
        await page.waitForLoadState("domcontentloaded");
        await pause(2500);
      }
    }
    return resume();
  }
  async function resume() {
    active();
    const simplify =
      installed() && (await scan()).length > 0 && (await autofill());
    return result({ simplify });
  }
  async function set(f, value) {
    const el = at(f);
    if (f.type === "select")
      await el.selectOption(value ? { label: value } : "");
    else if (f.type === "checkbox")
      await el.setChecked(value === "Yes", { force: true });
    else if (f.type === "radio") {
      const index = f.options.indexOf(value);
      if (index < 0) throw Error("Missing option");
      const name = await el.getAttribute("name");
      await f.frame
        .locator(`input[type=radio][name="${quote(name)}"]`)
        .nth(index)
        .check({ force: true });
    } else if (f.type === "combobox") {
      await el.click({ force: true });
      await el.fill(value);
      const options = f.frame.locator("[role=option]:visible");
      await options.first().waitFor();
      await pause(400);
      const list = (await options.allInnerTexts()).map((t) =>
        t.trim().toLowerCase(),
      );
      const exact = list.indexOf(value.toLowerCase());
      // Never settle for a different answer than the one that was approved.
      if (exact < 0) {
        f.offered = (await options.allInnerTexts()).map((t) => t.trim());
        await el.fill("");
        await page.keyboard.press("Escape");
        throw Error("Missing option");
      }
      await options.nth(exact).click();
    } else await el.fill(value);
  }
  const same = (a, b) =>
    a.replace(/\s+/g, "").toLowerCase() === b.replace(/\s+/g, "").toLowerCase();
  const matches = (f, value) =>
    same(f.value, value) ||
    // Sites reformat phone numbers as they are typed.
    (/phone|mobile/i.test(f.label) &&
      value.replace(/\D/g, "").length > 6 &&
      f.value.replace(/\D/g, "").endsWith(value.replace(/\D/g, "").slice(-10)));
  async function fill(answers, files, submit) {
    const before = await scan();
    if (locked(before)) return { blocked: "signin" };
    // Some lists show a short form of the exact option that was picked.
    const picked = new Set(),
      refused = new Set();
    for (const f of before) {
      try {
        if (f.type === "file" && files[f.key])
          await at(f).setInputFiles({
            name: files[f.key].name,
            mimeType: files[f.key].type || "application/octet-stream",
            buffer: Buffer.from(files[f.key].bytes),
          });
        else if (
          f.type !== "file" &&
          Object.hasOwn(answers, f.key) &&
          !matches(f, answers[f.key])
        ) {
          await set(f, answers[f.key]);
          if (f.type === "combobox") picked.add(f.key);
        }
      } catch {
        // The check below reports anything that did not stick.
        if (f.type === "file") refused.add(f.key);
      }
    }
    await pause(1200);
    let after = await scan();
    // Some sites clear the box while they upload, then show the file's name.
    const lost = (f) =>
      f.type === "file" && files[f.key] && (refused.has(f.key) || !f.value);
    for (let i = 0; i < 8 && !refused.size && after.some(lost); i++) {
      await pause(1000);
      after = await scan();
    }
    // An answer can reveal an account form. Passwords are typed in Chrome only.
    if (locked(after)) return { blocked: "signin" };
    const problems = after
      .filter(
        (f) =>
          (f.required && !f.value) ||
          lost(f) ||
          (f.type !== "file" &&
            Object.hasOwn(answers, f.key) &&
            !(picked.has(f.key) && f.value) &&
            !matches(f, answers[f.key])),
      )
      .map((f) => f.label);
    // Questions can appear after an answer. Those need approval too.
    const added = after
      .filter(
        (f) => f.type !== "file" && f.value && !Object.hasOwn(answers, f.key),
      )
      .map((f) => f.label);
    if (problems.length || added.length) {
      await readOptions(after);
      // Lists that load while typing can now offer the site's own choices.
      for (const f of after)
        f.options ??= before.find((b) => b.key === f.key)?.offered;
      return { problems: [...problems, ...added], fields: visible(after) };
    }
    if (!submit) return { filled: true };
    return send(after[0]?.frame);
  }
  async function send(frame) {
    if (!frame) return { blocked: "noform" };
    // Skip buttons that belong to Simplify's panel.
    const named = async (name) => {
      for (const button of await frame
        .getByRole("button", { name })
        .filter({ visible: true })
        .all())
        if (
          await button.evaluate(
            (el) =>
              !el
                .getRootNode()
                .host?.classList.contains("simplify-jobs-shadow-root"),
          )
        )
          return button;
    };
    const button = await named(/^submit( (my|your|this))?( application)?$/i);
    if (!button) {
      const next = await named(/^(next|continue|save and continue)$/i);
      if (!next) return { blocked: "nosubmit" };
      await next.click();
      await pause(2500);
      return result({ next: true });
    }
    const text = () =>
      Promise.all(
        page.frames().map((f) =>
          f
            .locator("body")
            .innerText({ timeout: 1000 })
            .catch(() => ""),
        ),
      ).then((all) => all.join("\n"));
    const already = confirmed.test(await text());
    try {
      await button.click();
      for (let i = 0; i < 25; i++) {
        await pause(1000);
        // Leave human checks to the person applying.
        if (
          await page
            .locator(
              'iframe[src*="recaptcha"][src*="bframe"]:visible,iframe[src*="hcaptcha"][src*="challenge"]:visible',
            )
            .count()
        )
          return { blocked: "captcha" };
        if (!already && confirmed.test(await text()))
          return { submitted: true };
      }
    } catch {
      // A slow site or a closed tab. The employer may have it all the same.
    }
    return { blocked: "unconfirmed" };
  }
  // One step at a time, so a double click cannot submit twice. A skipped role
  // can still be busy, so the next one waits for it, and only the newest starts.
  let busy = null,
    newest = 0;
  const step =
    (fn, waits) =>
    async (...args) => {
      if (busy && !waits)
        return { error: "An application is already in progress." };
      if (waits) {
        const turn = ++newest;
        while (busy) await busy;
        if (turn !== newest) return { error: "Another role was started." };
      }
      let done;
      busy = new Promise((resolve) => (done = resolve));
      try {
        return await fn(...args);
      } catch (e) {
        return {
          error: /closed/i.test(e.message)
            ? "The application tab was closed. Start again."
            : e.message.split("\n")[0].slice(0, 300),
        };
      } finally {
        busy = null;
        done();
      }
    };
  return {
    installed,
    setup: step(async () => {
      await open("https://simplify.jobs/auth/login");
      if (!installed()) await open(store);
      return {};
    }),
    start: step(start, true),
    resume: step(resume),
    fill: step(fill),
    close: () => context?.close().catch(() => {}),
  };
}
module.exports = { applier };
