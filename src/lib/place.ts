/**
 * Which property this is about. The first one, Bayagima, has the website, and its data is in the
 * database `DB`. Every other property is a copy of the staff system with a database of its own.
 *
 * `src/lib/property.mjs` runs before the site and puts the property's database in the place of
 * `DB`. So `getDb()` always opens the right one, and no page has to think about it. This file also
 * runs in the browser.
 */
export type Place = {
  /** Which of the databases in wrangler.jsonc: "2" is `DB_2`. The first property is "1". */
  slot: string;
  name: string;
  town: string;
  /** Two letters, such as "LK". */
  country: string;
  timeZone: string;
  /** The money that guests pay with here, besides dollars. */
  currency: string;
};

export const FIRST: Place = {
  slot: "1",
  name: "Bayagima",
  town: "Ahangama",
  country: "LK",
  timeZone: "Asia/Colombo",
  currency: "LKR",
};

/** Says which property the browser is at: "2.THB.Asia/Bangkok". The browser may read it. */
export const PLACE_COOKIE = "property";
export const toCookie = (p: Place) => [p.slot, p.currency, p.timeZone].join(".");

function inBrowser(): Place {
  if (!/^\/(staff|outsideguest-tab)(\/|$)/.test(location.pathname)) return FIRST;
  const kept = document.cookie.split("; ").find((c) => c.startsWith(`${PLACE_COOKIE}=`));
  const [slot, currency, timeZone] = decodeURIComponent(kept?.split("=")[1] ?? "").split(".");
  return timeZone ? { ...FIRST, name: "", town: "", country: "", slot, currency, timeZone } : FIRST;
}

/** In the browser, only the slot, the currency and the time zone are known of other properties. */
export function place(): Place {
  if (typeof document !== "undefined") return inBrowser();
  // Where OpenNext keeps what belongs to this request. There is nothing while the site is built.
  const context = (globalThis as Record<symbol, { env?: { PROPERTY?: Place } } | undefined>)[
    Symbol.for("__cloudflare-context__")
  ];
  return context?.env?.PROPERTY ?? FIRST;
}

/** The website, card payments, emails and booking sites belong to the first property alone. */
export const isFirst = () => place().slot === FIRST.slot;

/** After a time of day: "Sri Lanka time". */
export const zoneName = () => (isFirst() ? "Sri Lanka time" : "local time");

/** The local money in a sentence: "rupees", or its three letters. */
export const localMoney = () => (place().currency === "LKR" ? "rupees" : place().currency);
