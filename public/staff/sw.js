// Runs in the browser of the front desk. When a backend page can't be reached, it shows the last
// desk list instead. The page saves that list, see src/components/staff/save-desk-list.tsx.

const LIST = "/staff/list";
/** After this, a page counts as unreachable. A weak connection can hang for minutes. */
const PATIENCE = 20_000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// We only get a knock, without a word in it. So nothing about guests passes through other companies.
self.addEventListener("push", (event) => event.waitUntil(tell()));

async function tell() {
  let news = { title: "Bayagima", body: "Something new is waiting.", url: "/staff" };
  try {
    const answer = await fetch("/staff/news", { signal: AbortSignal.timeout(8_000) });
    if (answer.ok && !answer.redirected) news = await answer.json();
  } catch {
    // Without internet for the details, the knock itself still counts.
  }
  // The same tag, so that the newest replaces the one before.
  return self.registration.showNotification(news.title, {
    body: news.body,
    tag: "news",
    renotify: true,
    icon: "/staff/app-192.png",
    data: news.url,
  });
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(open(event.notification.data || "/staff"));
});

async function open(url) {
  const [here] = await self.clients.matchAll({ type: "window" });
  if (!here) return self.clients.openWindow(url);
  await here.focus();
  return here.navigate(url).catch(() => self.clients.openWindow(url));
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  // Only whole pages. Forms and everything else go straight to the network.
  if (request.mode !== "navigate" || request.method !== "GET") return;
  event.respondWith(load(request));
});

async function load(request) {
  const saved = await (await caches.open("desk")).match(LIST);
  if (!saved) return fetch(request);
  let timer;
  const tooLong = new Promise((_, fail) => {
    timer = setTimeout(() => fail(new Error("Too slow")), PATIENCE);
  });
  try {
    const answer = await Promise.race([fetch(request), tooLong]);
    // The desk list itself also stands in when the backend is up but broken.
    if (new URL(request.url).pathname !== LIST || answer.status < 500) return answer;
  } catch {
    // No connection. The saved list follows.
  } finally {
    clearTimeout(timer);
  }
  const page = (await saved.text()).replace(
    "<!--offline-->",
    '<p class="down"><b>The backend can’t be reached.</b> This is the last list this computer saved. Nothing you see here is live. <a href="">Try again</a></p>',
  );
  return new Response(page, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
