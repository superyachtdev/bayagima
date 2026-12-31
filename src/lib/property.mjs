// Runs before the site, see `worker.mjs`. `src/lib/place.ts` explains how it fits together.

const AT_WORK = /^\/(staff|outsideguest-tab)(\/|$)/;
/** Ticket printers have no cookie, so their address names the property: /print/2-key/bar. */
const PRINTER = /^\/print\/(\d+)-/;

/** The number of the property that a request is for. */
export function slotOf(request) {
  const { pathname } = new URL(request.url);
  const printer = PRINTER.exec(pathname);
  if (printer) return printer[1];
  if (!AT_WORK.test(pathname)) return "1";
  return /(?:^|; )property=(\d+)/.exec(request.headers.get("cookie") ?? "")?.[1] ?? "1";
}

const COLUMNS = 'slot, name, town, country, time_zone as "timeZone", currency';

/** What the site gets instead of `env`, so that it works with the data of that property. */
const at = (env, place) => ({ ...env, DB: env[`DB_${place.slot}`], MAIN_DB: env.DB, PROPERTY: place });

/**
 * The settings for one request. A database that can't be read is an error here and not a reason to
 * go on, because then staff would work in the data of another property.
 */
export async function envFor(request, env) {
  const slot = slotOf(request);
  if (slot === "1" || !env[`DB_${slot}`]) return env;
  const place = await env.DB.prepare(`select ${COLUMNS} from places where slot = ? and ready = 1`)
    .bind(slot)
    .first();
  return place ? at(env, place) : env;
}

/** The settings for each property after the first, for the timer. */
export async function otherPlaces(env) {
  if (!env.DB) return [];
  const { results } = await env.DB.prepare(`select ${COLUMNS} from places where ready = 1`).all();
  return results.filter((place) => env[`DB_${place.slot}`]).map((place) => at(env, place));
}
