// Turns resume files into clean text, and clean text into something readable.
const marks = /^[ \t]*(?:[•●▪◦‣∙·○■□➢➤❖*]|[-–—](?=\s))[ \t]*/;
const bullet = (line) => marks.test(line);

// Designers space out headings, which arrive as "E X P E R I E N C E".
const unspaced = (line) =>
  /^(?:\p{L} {1,4}){3,}\p{L}$/u.test(line)
    ? line
        .split(/ {2,}/)
        .map((word) => word.replaceAll(" ", ""))
        .join(" ")
    : line;
export function clean(text) {
  return (
    text
      .replace(/\r\n?/g, "\n")
      .replace(/[ﬀ-ﬆ]/g, (c) => c.normalize("NFKC"))
      .replace(/ /g, " ")
      .split("\n")
      .map((line) =>
        unspaced(
          line
            .replace(marks, "- ")
            // Icon fonts, invisible characters and control codes.
            .replace(/[-​-‍­﻿]/g, "")
            .replace(/[\0-\x08\x0B-\x1F\x7F]/g, "")
            .trimEnd(),
        ),
      )
      .join("\n")
      // A bullet can be stored apart from its text.
      .replace(/^- *\n+(?=[^\s-])/gm, "- ")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

// PDFs store positions, not lines. Rebuild lines from where the text sits.
// Each block is a line, or a whole bullet with every line it wraps over.
export function pageBlocks(items) {
  const lines = [];
  let line;
  for (const { str, transform, width, height } of items) {
    if (!str.trim()) continue;
    const [x, y] = transform.slice(4),
      size = height || line?.size || 10;
    const gap = line ? x - line.end : 0;
    // A jump back to the left at the same height is another column.
    if (!line || Math.abs(line.y - y) > size / 2 || gap < -size) {
      line = { x, y, size, text: str, end: x + width };
      lines.push(line);
      continue;
    }
    const space = /\s$/.test(line.text) || /^\s/.test(str);
    line.text +=
      (gap > size * 3 ? "\t" : !space && gap > size * 0.15 ? " " : "") + str;
    line.end = x + width;
  }
  const blocks = [];
  let last, item;
  for (const next of lines) {
    const drop = last && last.y - next.y,
      apart =
        !!last && (drop < 0 || drop > Math.max(last.size, next.size) * 1.8);
    last = next;
    if (bullet(next.text)) item = next;
    // Text indented under a bullet is the rest of that bullet.
    else if (item && !apart && next.x > item.x + 2) {
      const block = blocks.at(-1);
      block.text += (/[\s-]$/.test(block.text) ? "" : " ") + next.text.trim();
      block.lines.push(next);
      continue;
    } else item = null;
    blocks.push({ text: next.text.trim(), apart, lines: [next] });
  }
  return blocks;
}
export const pageText = (items) =>
  pageBlocks(items)
    .map((b, i) => (i ? (b.apart ? "\n\n" : "\n") : "") + b.text)
    .join("");

export async function openPdf(bytes) {
  const pdf = await import("./vendor/pdf.min.mjs");
  pdf.GlobalWorkerOptions.workerSrc = new URL(
    "./vendor/pdf.worker.min.mjs",
    import.meta.url,
  ).href;
  // The reader takes ownership of the bytes, so hand it a copy.
  return pdf.getDocument({ data: bytes.slice(), isEvalSupported: false });
}
async function readPdf(file) {
  const loading = await openPdf(new Uint8Array(await file.arrayBuffer()));
  try {
    const doc = await loading.promise;
    if (doc.numPages > 100) throw Error("PDF page limit");
    let text = "";
    const links = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      text += pageText((await page.getTextContent()).items) + "\n";
      if (text.length > 500000) throw Error("Document text limit");
      for (const { url } of await page.getAnnotations())
        if (url) links.push(url);
    }
    return { text, links };
  } finally {
    await loading.destroy();
  }
}
async function readDocx(file) {
  const names = ["word/document.xml", "word/_rels/document.xml.rels"],
    found = new Set();
  const files = fflate.unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (x) => {
      if (!names.includes(x.name)) return false;
      if (found.has(x.name) || x.originalSize > 8000000)
        throw Error("Invalid document size");
      found.add(x.name);
      return true;
    },
  });
  const [doc, rels] = names.map(
    (name) =>
      files[name] &&
      new DOMParser().parseFromString(
        fflate.strFromU8(files[name]),
        "application/xml",
      ),
  );
  // Word keeps bullets as paragraph settings, not as characters.
  const listed = (p) => {
    const style = [...p.children].find((el) => el.nodeName === "w:pPr");
    return [...(style?.children ?? [])].some(
      (el) =>
        el.nodeName === "w:numPr" ||
        (el.nodeName === "w:pStyle" &&
          /bullet/i.test(el.getAttribute("w:val"))),
    );
  };
  // Text boxes are stored twice, so skip the fallback copy.
  const text = (node) => {
    if (["mc:Fallback", "w:pPr"].includes(node.nodeName)) return "";
    if (node.nodeName === "w:t") return node.textContent;
    if (node.nodeName === "w:tab") return "\t";
    if (["w:br", "w:cr"].includes(node.nodeName)) return "\n";
    const inner = [...node.children].map(text).join("");
    if (node.nodeName !== "w:p") return inner;
    return (inner.trim() && listed(node) ? "- " : "") + inner + "\n";
  };
  return {
    text: text(doc.documentElement),
    links: [...(rels?.querySelectorAll("Relationship") ?? [])].map(
      (el) => el.getAttribute("Target") ?? "",
    ),
  };
}
// Returns the text and the LinkedIn address, which is often only a link.
export async function readFile(file) {
  if (file.size > 12000000) throw Error("Choose a file under 12 MB.");
  const { text, links } = /\.pdf$/i.test(file.name)
    ? await readPdf(file)
    : /\.docx$/i.test(file.name)
      ? await readDocx(file)
      : { text: await file.text(), links: [] };
  return {
    text: clean(text),
    linkedin: linkedinUrl(links.join("\n")) || linkedinUrl(text),
  };
}
// The clean address of a personal profile, or nothing.
export function linkedinUrl(text) {
  const name = String(text ?? "").match(
    /(?<![\w-])(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([\p{L}\p{N}%_-]+)/iu,
  )?.[1];
  return name ? "https://www.linkedin.com/in/" + name + "/" : "";
}
// Contact details a resume or LinkedIn text states, without guessing. The name
// is only taken when the first line is nothing else.
export function contactFrom(resume = "", profile = "", linkedin = "") {
  const both = resume + "\n" + profile,
    find = (test) => both.match(test)?.[0] ?? "";
  const name = (text) => {
    const line =
      clean(text)
        .split("\n")
        .find((x) => x.trim())
        ?.trim() ?? "";
    const only = line.split(/[|,\t•·]/)[0].trim();
    if (
      !/^\p{L}[\p{L}.'’-]*( \p{L}[\p{L}.'’-]*){1,3}$/u.test(only) ||
      /\b(resume|curriculum|vitae|cv|profile|contact|engineer|developer|manager|designer|analyst|senior|software|summary|experience)\b/i.test(
        only,
      )
    )
      return "";
    return /\p{Ll}/u.test(only)
      ? only
      : only
          .toLowerCase()
          .replace(/(?<![\p{L}'’])\p{L}|(?<=['’-])\p{L}/gu, (c) =>
            c.toUpperCase(),
          );
  };
  return {
    preferredName: name(resume) || name(profile),
    email: find(/[\w.+-]+@[\w-]+(\.[\w-]+)+/),
    // Long enough for a phone number, and not a range of years.
    phone: find(
      /(?<![\w/.-])(\+\d{1,3}[ .-]?)?(\(\d{3}\) ?|\d{3}[ .-])\d{3}[ .-]\d{4}(?![\w-])/,
    ),
    linkedin: linkedin || linkedinUrl(both),
    website: find(/(https?:\/\/)?(www\.)?github\.com\/[\w-]+/i),
  };
}

const sections =
  /^(professional |work |technical |relevant |core |selected )?(summary|profile|about( me)?|objective|experience|employment( history)?|work history|education|skills|projects|certifications?|awards|publications|volunteering|volunteer experience|languages|interests|competencies|leadership)( (and|&) \w+)?:?$/i;
const isHeading = (line) =>
  line.length < 50 &&
  (sections.test(line) ||
    (/\p{Lu}{3}/u.test(line) && !/[\p{Ll}\d@|,]/u.test(line)));
// Plain text as a page with headings and bullets. "esc" makes a line safe.
export function readable(text, esc) {
  let list = false,
    html = "",
    first = true;
  for (const raw of clean(text).split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const item = bullet(line);
    if (item !== list) html += item ? "<ul>" : "</ul>";
    list = item;
    if (item) html += `<li>${esc(line.replace(marks, ""))}</li>`;
    else if (isHeading(line)) html += `<h3>${esc(line)}</h3>`;
    else if (first && line.length < 60) html += `<h2>${esc(line)}</h2>`;
    else
      html += `<p>${line
        .split("\t")
        .filter((part) => part.trim())
        .map((part) => `<span>${esc(part.trim())}</span>`)
        .join("")}</p>`;
    first = false;
  }
  return html + (list ? "</ul>" : "");
}
