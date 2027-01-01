// Whether postings the AI found are still open. Each one is asked about once.
export function createLooks({ render }) {
  const known = new Map();
  let waiting = 0;
  // Returns "checking", or { open, posted } where open can be null.
  function status(url) {
    if (!known.has(url)) {
      known.set(url, "checking");
      waiting++;
      api
        .jobLook(url)
        .catch(() => ({ open: null }))
        .then((r) => {
          known.set(url, r);
          // Draw once, when the last one has answered.
          if (!--waiting) render();
        });
    }
    return known.get(url);
  }
  return { status };
}
