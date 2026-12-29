// What Cloudflare runs: the site as OpenNext builds it, and a timer (see `triggers` in wrangler.jsonc).
import site from "./.open-next/worker.js";
import { redirect } from "./src/lib/address.mjs";

const worker = {
  fetch: (request, env, context) =>
    redirect(request, env.SITE_URL) ?? site.fetch(request, env, context),
  async scheduled(event, env, context) {
    // Only this copy of the program knows the key, so nobody outside can set off the timer.
    globalThis.clockKey ??= crypto.randomUUID();
    // Reading Airbnb has a timer of its own, so that emails do not run more often because of it.
    const job = event.cron === "*/5 * * * *" ? "?do=airbnb" : "";
    const answer = await site.fetch(
      new Request(`https://bayagima.com/clock${job}`, {
        method: "POST",
        headers: { "x-clock": globalThis.clockKey },
      }),
      env,
      context,
    );
    if (!answer.ok) console.error("The timer failed:", answer.status);
  },
};

export default worker;
