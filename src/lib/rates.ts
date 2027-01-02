import { addDays, formatDay, nightsBetween, type Block, type Day } from "./dates";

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
  /** The staff service fee, on top of the price of the nights. 0 when the price includes it. */
  servicePercent: number;
  minNights: number;
  noticeDays: number;
  /** A percentage off each night of a longer stay. */
  longStay: { nights: number; percent: number } | null;
  /** A percentage off each night when the guest arrives this many days from today, or sooner. */
  lastMinute: { days: number; percent: number } | null;
  /** Nights that staff marked by hand. They come before the season. */
  periods: Period[];
  /** What guests above a number cost each night. Only for hotel rooms. */
  extraGuests?: { included: number; adultCents: number; childCents: number } | null;
};

export type Party = { adults: number; children: number };

/** Another way to book the same room, see `rate_plans`. */
export type Plan = {
  id: number;
  name: string;
  about: string;
  percentOff: number;
  guestCents: number;
  terms: string;
  cancelDays: number | null;
  payInFull: boolean;
};

export type Discount = "long-stay" | "last-minute" | "offer";

export type Quote = {
  nights: number;
  /** Nights at the same rate, together. */
  lines: { nights: number; nightlyCents: number }[];
  /** What depends on the number of guests, such as an extra bed or breakfast. */
  guestLines: PriceLine[];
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
  /** Without it, the price is for as many guests as it covers. */
  party?: Party;
  plan?: Plan | null;
};

/** Children come last, so they are the extra ones before an adult is. */
function guestLinesOf(rates: Rates, nights: number, party?: Party, plan?: Plan | null): PriceLine[] {
  if (!party) return [];
  const { adults, children } = party;
  const all = adults + children;
  const { included, adultCents, childCents } = rates.extraGuests ?? NOBODY_EXTRA;
  const over = included > 0 ? Math.max(all - included, 0) : 0;
  const moreChildren = Math.min(over, children);
  const moreAdults = over - moreChildren;
  const line = (count: number, what: string, cents: number) => ({
    what: `${what}, ${countNights(nights)}`,
    cents: count * cents * nights,
  });
  return [
    line(moreAdults, moreAdults === 1 ? "Extra adult" : `${moreAdults} extra adults`, adultCents),
    line(moreChildren, moreChildren === 1 ? "Extra child" : `${moreChildren} extra children`, childCents),
    line(all, `${plan?.name} for ${all}`, plan?.guestCents ?? 0),
  ].filter((l) => l.cents > 0);
}
const NOBODY_EXTRA = { included: 0, adultCents: 0, childCents: 0 };

/** A guest who qualifies for several discounts gets the largest one, not all of them. */
export function quote(
  rates: Rates,
  arrive: Day,
  leave: Day,
  { offerPercent = 0, today, party, plan }: QuoteOptions = {},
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
    const usual = rateOf(rates, addDays(arrive, i)).nightlyCents;
    const full = plan ? Math.round((usual * (100 - plan.percentOff)) / 100) : usual;
    const nightlyCents = Math.round((full * (100 - percentOff)) / 100);
    const line = lines.find((l) => l.nightlyCents === nightlyCents);
    if (line) line.nights++;
    else lines.push({ nights: 1, nightlyCents });
  }
  const { cleaningCents, servicePercent } = rates;
  const nightsCents = lines.reduce((sum, l) => sum + l.nights * l.nightlyCents, 0);
  const guestLines = guestLinesOf(rates, nights, party, plan);
  const guestCents = guestLines.reduce((sum, l) => sum + l.cents, 0);
  const serviceCents = Math.round(((nightsCents + guestCents) * servicePercent) / 100);
  return {
    nights,
    lines,
    guestLines,
    cleaningCents,
    servicePercent,
    serviceCents,
    totalCents: nightsCents + guestCents + cleaningCents + serviceCents,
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
    ...price.guestLines,
    ...(price.cleaningCents > 0 ? [{ what: "Cleaning", cents: price.cleaningCents }] : []),
    ...(price.serviceCents > 0
      ? [{ what: `Staff service fee (${price.servicePercent}%)`, cents: price.serviceCents }]
      : []),
  ];
}

// ---------------------------------------------------------------- extras and deposits

/** Something a guest can add while booking, see `extras`. */
export type OnlineExtra = {
  id: number;
  name: string;
  kind: "food" | "drinks" | "tours" | "transport" | "laundry" | "other";
  cents: number;
  per: "stay" | "night" | "guest" | "guest-night";
};
export type ChosenExtra = Pick<OnlineExtra, "id" | "kind" | "cents"> & { what: string };

export const PER = {
  stay: "once",
  night: "per night",
  guest: "per guest",
  "guest-night": "per guest and night",
} satisfies Record<OnlineExtra["per"], string>;

/** An extra as it goes on the bill, with the price for the whole stay. */
export function chooseExtra(extra: OnlineExtra, guests: number, nights: number): ChosenExtra {
  const { id, name, kind, cents, per } = extra;
  const count =
    (per === "guest" || per === "guest-night" ? guests : 1) *
    (per === "night" || per === "guest-night" ? nights : 1);
  return { id, kind, what: count > 1 ? `${name} × ${count}` : name, cents: cents * count };
}

export const sumOf = (lines: { cents: number }[]) => lines.reduce((sum, l) => sum + l.cents, 0);

/** How much a guest pays to book, and how many days before arrival the rest is due. */
export type DepositRule = { percent: number; balanceDays: number };

/**
 * The deposit for a price, or null when all of it is paid at once. That is also so when the rest
 * would be due today already. `balanceOn` is null when the rest is paid at the hotel.
 */
export function depositOf(
  cents: number,
  rule: DepositRule | null,
  arrive: Day,
  today: Day,
): { cents: number; balanceOn: Day | null } | null {
  if (!rule || rule.percent <= 0 || rule.percent >= 100) return null;
  const balanceOn = rule.balanceDays > 0 ? addDays(arrive, -rule.balanceDays) : null;
  if (balanceOn && balanceOn <= today) return null;
  const deposit = Math.round((cents * rule.percent) / 100);
  return deposit > 0 && deposit < cents ? { cents: deposit, balanceOn } : null;
}

/**
 * Villa guests can pay half when they book. The other half is charged by itself on the day after
 * they can last cancel. Null when nobody can cancel online, because there is no such day then.
 */
export const halfRule = (cancelDays: number | null): DepositRule | null =>
  cancelDays !== null && cancelDays > 1 ? { percent: 50, balanceDays: cancelDays - 1 } : null;

/** What a guest who pays half agrees to, after the cancellation terms. Saved with the booking. */
export const halfTerms = (restCents: number, currency: string, on: Day): string =>
  `You pay half now. We charge the other half, ${money(restCents, currency)}, to the same card on ${plainDay(on)}, without asking again. If that doesn’t go through, we email you a link to pay it, and try the card again for ${PAY_DAYS} days. If it is still unpaid after that, we cancel your booking and keep the first half.`;

/** How many days a guest has to pay the second half once their card was refused. */
export const PAY_DAYS = 2;

/** "5 March 2027" */
export const plainDay = (day: Day) =>
  formatDay(day, { day: "numeric", month: "long", year: "numeric" });

/**
 * Spreads guests over rooms that sleep this many each. Every room gets an adult, and each other
 * guest goes where the most space is left. Null if they don't fit.
 */
export function spreadGuests({ adults, children }: Party, sleeps: number[]): Party[] | null {
  if (adults < sleeps.length || adults + children > sleeps.reduce((sum, n) => sum + n, 0)) return null;
  const rooms = sleeps.map(() => ({ adults: 1, children: 0 }));
  const space = (i: number) => sleeps[i] - rooms[i].adults - rooms[i].children;
  const place = (who: keyof Party) => {
    const best = rooms.reduce((most, _, i) => (space(i) > space(most) ? i : most), 0);
    rooms[best][who]++;
  };
  for (let i = sleeps.length; i < adults; i++) place("adults");
  for (let i = 0; i < children; i++) place("children");
  return rooms;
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
