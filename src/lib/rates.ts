import { addDays, nightsBetween, type Block, type Day } from "./dates";

/** Prices are in cents. This file also runs in the guest's browser, to show the price as they pick. */
export type Period = Block & {
  rate: "peak" | "off-peak" | "own";
  nightlyCents: number;
  minNights: number;
};

/** The first and the last off-peak night of every year, as month and day: "05-01". */
export type OffPeak = { from: string; until: string };

export type Rates = {
  currency: string;
  offPeakCents: number;
  peakCents: number;
  offPeak: OffPeak;
  cleaningCents: number;
  /** The staff service fee, on top of the price of the nights. */
  servicePercent: number;
  minNights: number;
  noticeDays: number;
  /** A percentage off each night of a longer stay. */
  longStay: { nights: number; percent: number } | null;
  /** A percentage off each night when the guest arrives this many days from today, or sooner. */
  lastMinute: { days: number; percent: number } | null;
  /** Nights that staff marked by hand. They come before the season. */
  periods: Period[];
};

export type Discount = "long-stay" | "last-minute" | "offer";

export type Quote = {
  nights: number;
  /** Nights at the same rate, together. */
  lines: { nights: number; nightlyCents: number }[];
  cleaningCents: number;
  servicePercent: number;
  serviceCents: number;
  totalCents: number;
  /** The discount, already in the prices above. */
  percentOff: number;
  /** What the discount is for. */
  discount: Discount | null;
  /** The shortest stay for this arrival date. The stay cannot be booked if it is shorter. */
  minNights: number;
};

function isOffPeak(night: Day, { from, until }: OffPeak): boolean {
  const day = night.slice(5);
  return from <= until ? from <= day && day <= until : from <= day || day <= until;
}

/** What one night costs, and why. */
export function rateOf(
  rates: Rates,
  night: Day,
): Pick<Period, "rate" | "nightlyCents" | "minNights"> {
  const marked = rates.periods.find((p) => p.start <= night && night < p.end);
  if (marked) return marked;
  const { minNights } = rates;
  return isOffPeak(night, rates.offPeak)
    ? { rate: "off-peak", nightlyCents: rates.offPeakCents, minNights }
    : { rate: "peak", nightlyCents: rates.peakCents, minNights };
}

type QuoteOptions = {
  /** From an offer code that is still good. */
  offerPercent?: number;
  /** The day the guest books. Without it there is no last-minute discount. */
  today?: Day;
};

/** A guest who qualifies for several discounts gets the largest one, not all of them. */
export function quote(
  rates: Rates,
  arrive: Day,
  leave: Day,
  { offerPercent = 0, today }: QuoteOptions = {},
): Quote {
  const nights = nightsBetween(arrive, leave);
  const { longStay, lastMinute } = rates;
  let percentOff = 0;
  let discount: Discount | null = null;
  const consider = (percent: number, reason: Discount) => {
    if (percent > percentOff) [percentOff, discount] = [percent, reason];
  };
  if (longStay && nights >= longStay.nights) consider(longStay.percent, "long-stay");
  if (lastMinute && today && nightsBetween(today, arrive) <= lastMinute.days) {
    consider(lastMinute.percent, "last-minute");
  }
  consider(offerPercent, "offer");
  const lines: Quote["lines"] = [];
  for (let i = 0; i < nights; i++) {
    const full = rateOf(rates, addDays(arrive, i)).nightlyCents;
    const nightlyCents = Math.round((full * (100 - percentOff)) / 100);
    const line = lines.find((l) => l.nightlyCents === nightlyCents);
    if (line) line.nights++;
    else lines.push({ nights: 1, nightlyCents });
  }
  const { cleaningCents, servicePercent } = rates;
  const nightsCents = lines.reduce((sum, l) => sum + l.nights * l.nightlyCents, 0);
  const serviceCents = Math.round((nightsCents * servicePercent) / 100);
  return {
    nights,
    lines,
    cleaningCents,
    servicePercent,
    serviceCents,
    totalCents: nightsCents + cleaningCents + serviceCents,
    percentOff,
    discount,
    minNights: rateOf(rates, arrive).minNights,
  };
}

export type PriceLine = { what: string; cents: number };

/** The price as guests read it. The lines add up to the total. */
export function priceLines(price: Quote, currency: string): PriceLine[] {
  const off = price.percentOff > 0 ? ` (${price.percentOff}% off)` : "";
  return [
    ...price.lines.map((l) => ({
      what: `${countNights(l.nights)} at ${money(l.nightlyCents, currency)}${off}`,
      cents: l.nights * l.nightlyCents,
    })),
    ...(price.cleaningCents > 0 ? [{ what: "Cleaning", cents: price.cleaningCents }] : []),
    ...(price.serviceCents > 0
      ? [{ what: `Staff service fee (${price.servicePercent}%)`, cents: price.serviceCents }]
      : []),
  ];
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

/** "3 nights", or "same day". */
export const stayLength = (b: { startsOn: Day; endsOn: Day; sameDay?: boolean }) =>
  b.sameDay ? "same day" : countNights(nightsBetween(b.startsOn, b.endsOn));
