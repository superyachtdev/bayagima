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
  /** Nights that staff marked by hand. They come before the season. */
  periods: Period[];
};

export type Quote = {
  nights: number;
  /** Nights at the same rate, together. */
  lines: { nights: number; nightlyCents: number }[];
  cleaningCents: number;
  servicePercent: number;
  serviceCents: number;
  totalCents: number;
  /** The discount for a longer stay or from an offer, already in the prices above. */
  percentOff: number;
  isOffer: boolean;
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

/** With an offer and a long stay, the guest gets the larger of the two discounts, not both. */
export function quote(rates: Rates, arrive: Day, leave: Day, offerPercent = 0): Quote {
  const nights = nightsBetween(arrive, leave);
  const forLongStay = rates.longStay && nights >= rates.longStay.nights ? rates.longStay.percent : 0;
  const isOffer = offerPercent > forLongStay;
  const percentOff = isOffer ? offerPercent : forLongStay;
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
    isOffer,
    minNights: rateOf(rates, arrive).minNights,
  };
}

export type PriceLine = { what: string; cents: number };

/** The price as guests read it. The lines add up to the total. */
export function priceLines(price: Quote, currency: string): PriceLine[] {
  return [
    ...price.lines.map((l) => ({
      what: `${countNights(l.nights)} at ${money(l.nightlyCents, currency)}`,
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
