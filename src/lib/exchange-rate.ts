import "server-only";
import { z } from "zod";
import type { Db } from "@/db";
import { addDays, todayInSriLanka, type Day } from "./dates";
import { readSettings, saveSettings } from "./hotel-settings";
import { place } from "./place";

const HOUR_MS = 3_600_000;
/** The rate changes at four in the morning, so it stays the same while guests pay. */
const CHANGES_AT_MS = 4 * HOUR_MS;

/** No source is believed outside of this. For other money than rupees we know no limits. */
const rateFor = (currency: string) =>
  currency === "LKR" ? z.number().min(100).max(1000) : z.number().positive().max(1_000_000);

/** Two free sources without a key. The second one is only asked when the first is not enough. */
type Source = { url: string; read: (body: unknown, today: Day) => number };
const sourcesFor = (currency: string): [Source, Source] => [
  {
    // Central banks, Sri Lanka's among them. See https://frankfurter.dev
    url: `https://api.frankfurter.dev/v2/rates?base=USD&quotes=${currency}`,
    read: (body, today) => {
      const [found] = z
        .tuple([z.object({ date: z.iso.date(), quote: z.literal(currency), rate: rateFor(currency) })])
        .parse(body);
      if (found.date < addDays(today, -7)) throw new Error("That rate is old");
      return found.rate;
    },
  },
  {
    // Asks for a link to its site, which is in Settings. See https://www.exchangerate-api.com/docs/free
    url: "https://open.er-api.com/v6/latest/USD",
    read: (body) =>
      z
        .object({ result: z.literal("success"), rates: z.object({ [currency]: rateFor(currency) }) })
        .parse(body).rates[currency],
  },
];

/** The rate from one source, or null if it is down or makes no sense. */
async function ask({ url, read }: Source, today: Day): Promise<number | null> {
  try {
    const answer = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6_000) });
    if (!answer.ok) throw new Error(`It answered ${answer.status}`);
    const rate = read(await answer.json(), today);
    // Two places behind the point, or more for money that is worth about as much as a dollar.
    const places = rate < 20 ? 10_000 : 100;
    return Math.round(rate * places) / places;
  } catch {
    console.error("Could not read the exchange rate from", new URL(url).hostname);
    return null;
  }
}

const isNear = (a: number, b: number, share: number) => Math.abs(a - b) <= b * share;

/**
 * Gets the rate for the local money once a day. When that fails, the last good rate stays and we try again
 * an hour later. A jump of more than a tenth in a day only counts if both sources say so.
 */
export async function updateRate(db: Db, now = new Date()): Promise<void> {
  const { rupees: last, rateDay, rateTriedAt } = await readSettings(db);
  const day = todayInSriLanka(new Date(now.getTime() - CHANGES_AT_MS));
  if (rateDay === day || now.getTime() - rateTriedAt < HOUR_MS) return;
  const { currency } = place();
  if (currency === "USD") return saveSettings(db, { rupees: 1, rateDay: day });
  await saveSettings(db, { rateTriedAt: now.getTime() });

  // Without a day, the rate was typed by hand, so there is nothing to compare with.
  const isLikely = (rate: number) => !rateDay || isNear(rate, last, 0.1);
  const [first, second] = sourcesFor(currency);
  let rate = await ask(first, day);
  if (rate === null || !isLikely(rate)) {
    const other = await ask(second, day);
    const agree = rate !== null && other !== null && isNear(rate, other, 0.05);
    if (!agree) rate = other !== null && isLikely(other) ? other : null;
  }
  if (rate !== null) await saveSettings(db, { rupees: rate, rateDay: day });
}
