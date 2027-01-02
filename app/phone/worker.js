// Shows notifications while the page is closed. The computer sealed the text,
// so the services that carry it cannot read it. This does nothing else.
addEventListener("push", (e) => {
  let body = "";
  try {
    body = String(e.data.json().text);
  } catch {
    // Phones want something shown every time.
  }
  e.waitUntil(
    registration.showNotification("RayJobPrep", {
      body: body || "An application needs you",
      icon: "icon-192.png",
      // A new one takes the place of the last, and still makes a sound.
      tag: "apply",
      renotify: true,
    }),
  );
});
// Opens the page on what needs the person. Nothing is sent from here.
addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    (async () => {
      // The page that turned notifications on was open before this worker.
      const [page] = await clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      if (!page) return clients.openWindow("/?check");
      page.postMessage("check");
      await page.focus();
    })(),
  );
});
