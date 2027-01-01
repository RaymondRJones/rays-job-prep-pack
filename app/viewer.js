// Shows the real resume PDF, with suggestions drawn on top of the page.
import { clean, openPdf, pageBlocks } from "./resume.js";

const key = (text) =>
  clean(text)
    .replace(/^- /, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();

let opened = { id: "" };
async function read(file) {
  const loading = await openPdf(file.bytes);
  const doc = await loading.promise;
  const pages = [];
  let text = "";
  for (let n = 1; n <= Math.min(doc.numPages, 10); n++) {
    const page = await doc.getPage(n),
      size = page.getViewport({ scale: 1 }),
      // Sharp on high density screens at any width the window allows.
      view = page.getViewport({ scale: 1700 / size.width });
    const canvas = document.createElement("canvas");
    canvas.width = view.width;
    canvas.height = view.height;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "Page " + n + " of " + file.name);
    await page.render({ canvas, viewport: view }).promise;
    const blocks = pageBlocks((await page.getTextContent()).items);
    text += blocks.map((b) => b.text).join("\n") + "\n";
    for (const b of blocks) {
      const boxes = b.lines.map((l) => {
        const [x, y] = size.convertToViewportPoint(l.x, l.y),
          [end] = size.convertToViewportPoint(l.end, l.y);
        return [x, y - l.size, end, y + l.size * 0.3];
      });
      b.key = key(b.text);
      b.box = union(boxes);
      b.lineHeight = b.lines[0].size / size.height;
    }
    pages.push({ canvas, blocks, width: size.width, height: size.height });
  }
  await loading.destroy();
  return { id: file.id, pages, text: key(text) };
}
const union = (boxes) => [
  Math.min(...boxes.map((b) => b[0])),
  Math.min(...boxes.map((b) => b[1])),
  Math.max(...boxes.map((b) => b[2])),
  Math.max(...boxes.map((b) => b[3])),
];
// A passage is one block, or several lines in a row. It has to be the only
// match, or the mark could land on the wrong job.
function place(pages, text) {
  const wanted = key(text),
    found = [];
  if (wanted.length < 8) return null;
  for (const page of pages)
    page.blocks.forEach((first, i) => {
      let sum = "";
      for (let j = i; j < page.blocks.length && j < i + 8; j++) {
        sum = (sum + " " + page.blocks[j].key).trim();
        if (!wanted.startsWith(sum)) return;
        if (sum === wanted) {
          const box = union(page.blocks.slice(i, j + 1).map((b) => b.box));
          return found.push({ page, box, lineHeight: first.lineHeight });
        }
      }
    });
  return found.length === 1 ? found[0] : null;
}
const percent = (n, of) => (100 * n) / of + "%";
function region(mark, { page, box, lineHeight }) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "region " + mark.tone;
  el.dataset.do = "mark:" + mark.key;
  el.dataset.mark = mark.key;
  el.dataset.line = lineHeight;
  el.title = mark.label;
  el.setAttribute("aria-label", mark.label);
  // New wording may use the whole line, as long as it stays in the margins.
  const end = mark.html
    ? Math.max(...page.blocks.map((b) => b.box[2]))
    : box[2];
  // Padding keeps the mark off the letters.
  Object.assign(el.style, {
    left: percent(box[0] - 3, page.width),
    top: percent(box[1] - 1, page.height),
    width: percent(end - box[0] + 6, page.width),
    height: percent(box[3] - box[1] + 2, page.height),
  });
  el.innerHTML = `<i>${mark.badge}</i>${mark.html ? `<span>${mark.html}</span>` : ""}`;
  return el;
}
// New wording is often longer, so shrink it to the space the old text had.
function fit(root) {
  for (const el of root.querySelectorAll(".region span")) {
    const sheet = el.closest(".leaf").clientHeight,
      size = el.parentElement.dataset.line * sheet;
    for (let share = 0.95; share >= 0.6; share -= 0.05) {
      el.style.fontSize = size * share + "px";
      if (el.scrollHeight <= el.parentElement.clientHeight + 2) break;
    }
  }
}
const sizes = new ResizeObserver((list) =>
  list.forEach((entry) => fit(entry.target)),
);
// Replaces the text version inside "root" when the PDF fits it. Returns
// whether it did, and whether the saved text still matches the file.
export async function showPdf(root, file, marks, text) {
  if (opened.id !== file.id) opened = await read(file);
  const { pages } = opened;
  if (!root.isConnected) return null;
  const placed = marks
    .map((mark) => [mark, place(pages, mark.text)])
    .filter(([, spot]) => spot);
  // None of the reviewed text is in this file, so it is another resume.
  if (marks.length && !placed.length) return null;
  root.replaceChildren(
    ...pages.map((page) => {
      const sheet = document.createElement("div");
      sheet.className = "leaf";
      sheet.append(
        page.canvas,
        ...placed
          .filter(([, spot]) => spot.page === page)
          .map(([mark, spot]) => region(mark, spot)),
      );
      return sheet;
    }),
  );
  sizes.disconnect();
  sizes.observe(root);
  fit(root);
  return {
    same: opened.text === key(text),
    missed: marks.length - placed.length,
  };
}
