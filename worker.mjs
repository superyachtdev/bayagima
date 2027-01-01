// What Cloudflare runs: the site as OpenNext builds it, and a timer (see `triggers` in wrangler.jsonc).
import { connect } from "cloudflare:sockets";
import site from "./.open-next/worker.js";
import { redirect } from "./src/lib/address.mjs";
import { inLanguage } from "./src/lib/whose-language.mjs";
import { envFor, otherPlaces } from "./src/lib/property.mjs";

// The site itself is built without Cloudflare, so it gets the way to a mailbox from here.
globalThis.openSocket = connect;

const worker = {
  async fetch(request, env, context) {
    return (
      redirect(request, env.SITE_URL) ??
      site.fetch(request, inLanguage(request, await envFor(request, env)), context)
    );
  },
  async scheduled(event, env, context) {
    // Only this copy of the program knows the key, so nobody outside can set off the timer.
    globalThis.clockKey ??= crypto.randomUUID();
    const run = async (at, job) => {
      const answer = await site.fetch(
        new Request(`https://bayagima.com/clock${job}`, {
          method: "POST",
          headers: { "x-clock": globalThis.clockKey },
        }),
        at,
        context,
      );
      if (!answer.ok) console.error("The timer failed:", answer.status);
    };
    // Reading Airbnb has a timer of its own, so that emails do not run more often because of it.
    // Only the first property is on Airbnb.
    if (event.cron === "*/5 * * * *") return run(env, "?do=airbnb");
    await run(env, "");
    for (const at of await otherPlaces(env)) await run(at, "");
  },
};

export default worker;
