import { addDays, nightsBetween, type Block, type Day } from "./dates";

/** Prices are in cents. This file also runs in the guest's browser, to show the price as they pick. */
export type Period = Block & { rate: "peak" | "own"; nightlyCents: number; minNights: number };

export type Rates = {
  currency: string;
  /** The off-peak rate, for every night outside the periods. */
  nightlyCents: number;
  cleaningCents: number;
  minNights: number;
  noticeDays: number;
  periods: Period[];
};

export type Quote = {
  nights: number;
  /** Nights at the same rate, together. */
  lines: { nights: number; nightlyCents: number }[];
  cleaningCents: number;
  totalCents: number;
  /** The shortest stay for this arrival date. The stay cannot be booked if it is shorter. */
  minNights: number;
};

export function quote(rates: Rates, arrive: Day, leave: Day): Quote {
  const periodOf = (night: Day) => rates.periods.find((p) => p.start <= night && night < p.end);
  const nights = nightsBetween(arrive, leave);
  const lines: Quote["lines"] = [];
  for (let i = 0; i < nights; i++) {
    const { nightlyCents } = periodOf(addDays(arrive, i)) ?? rates;
    const line = lines.find((l) => l.nightlyCents === nightlyCents);
    if (line) line.nights++;
    else lines.push({ nights: 1, nightlyCents });
  }
  return {
    nights,
    lines,
    cleaningCents: rates.cleaningCents,
    totalCents: lines.reduce((sum, l) => sum + l.nights * l.nightlyCents, rates.cleaningCents),
    minNights: (periodOf(arrive) ?? rates).minNights,
  };
}

/** "US$1,039", or "US$1,039.50" when there are cents. */
export function money(cents: number, currency: string): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

export const countNights = (n: number) => `${n} ${n === 1 ? "night" : "nights"}`;
