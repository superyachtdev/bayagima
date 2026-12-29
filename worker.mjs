// What Cloudflare runs: the site as OpenNext builds it, and a timer (see `triggers` in wrangler.jsonc).
import site from "./.open-next/worker.js";

const worker = {
  fetch: site.fetch,
  async scheduled(_event, env, context) {
    // Only this copy of the program knows the key, so nobody outside can set off the timer.
    globalThis.clockKey ??= crypto.randomUUID();
    const answer = await site.fetch(
      new Request("https://bayagima.com/clock", {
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
