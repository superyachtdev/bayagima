import { rupees } from "./rupees";
import { aheadOfUtc } from "./dates";

/**
 * What guests choose about a dish or drink, and its price in happy hour. Prices are in cents of a
 * rupee. This file also runs in the browser.
 */
export type Option = { name: string; lkr: number };
/** From each list in `one` they choose one. From `extra` they can add what they like. */
export type Choices = { one: Option[][]; extra: Option[] };
/** One line of an order, as the screen sends it. */
export type Wanted = { item: number; count: number; note: string; one: string[]; extra: string[] };

export const hasChoices = (c: Choices) => c.one.length > 0 || c.extra.length > 0;
export const optionsOf = (c: Choices) => [...c.one.flat(), ...c.extra];

/** Reads "Small, Large +500". Null if something can't be read, or is there twice. */
function readOptions(line: string): Option[] | null {
  const options = [];
  for (const part of line.split(/,(?!\d{3}\b)/)) {
    const text = part.trim();
    if (!text) continue;
    const [, name, price] = /^(.*?)(?:\s*\+\s*(?:lkr|rs\.?)?\s*([\d,]+))?$/i.exec(text)!;
    const lkr = price ? Number(price.replace(/,/g, "")) * 100 : 0;
    if (!name || name.length > 40 || lkr > 10_000_000) return null;
    options.push({ name, lkr });
  }
  return options;
}

/** From the two fields on the menu page. Each line of the first is a choice of its own. */
export function readChoices(one: string, extra: string): Choices | null {
  const lists = one.split("\n").map(readOptions);
  const adds = readOptions(extra.replace(/\n/g, ","));
  if (!adds || lists.some((list) => !list)) return null;
  const choices = { one: lists.filter((l) => l!.length > 0) as Option[][], extra: adds };
  const names = optionsOf(choices).map((o) => o.name.toLowerCase());
  const isShort = choices.one.length <= 5 && names.length <= 30;
  // A choice between one thing is none, and the recipes find an option by its name.
  if (!isShort || choices.one.some((l) => l.length < 2) || new Set(names).size < names.length) {
    return null;
  }
  return choices;
}

export const optionText = (o: Option) => (o.lkr > 0 ? `${o.name} +${o.lkr / 100}` : o.name);
export const listText = (options: Option[]) => options.map(optionText).join(", ");

/** What they chose, or null if a choice is missing or no longer on the menu. */
export function pickOptions(c: Choices, want: Pick<Wanted, "one" | "extra">): Option[] | null {
  if (want.one.length !== c.one.length) return null;
  const picked = [
    ...c.one.map((list, n) => list.find((o) => o.name === want.one[n])),
    ...[...new Set(want.extra)].map((name) => c.extra.find((o) => o.name === name)),
  ];
  return picked.some((o) => !o) ? null : (picked as Option[]);
}

/** "Flat white (Large, Oat milk)", for the kitchen and the bill. */
export const withOptions = (name: string, options: Option[]) =>
  options.length > 0 ? `${name} (${options.map((o) => o.name).join(", ")})` : name;
export const priceWith = (lkr: number, options: Option[]) =>
  options.reduce((sum, o) => sum + o.lkr, lkr);

type Happy = {
  happyPercent: number;
  happyFrom: string;
  happyUntil: string;
  happyDays: number[];
  happyFor: string[];
};

/** If it is happy hour now. By the clock at the property. */
export function isHappy(s: Happy, now = new Date()): boolean {
  const here = new Date(now.getTime() + aheadOfUtc(now));
  const time = here.toISOString().slice(11, 16);
  return (
    s.happyPercent > 0 &&
    time >= s.happyFrom &&
    time < s.happyUntil &&
    (s.happyDays.length === 0 || s.happyDays.includes(here.getUTCDay()))
  );
}

/** The menu with the prices of this moment. `was` is there while something costs less. */
export function menuNow<T extends { kind: string; category: string; lkr: number }>(
  menu: T[],
  s: Happy,
  now = new Date(),
): (T & { was?: number })[] {
  if (!isHappy(s, now)) return menu;
  return menu.map((item) => {
    const isIn = s.happyFor.length > 0 ? s.happyFor.includes(item.category) : item.kind === "drinks";
    if (!isIn) return item;
    // To the rupee.
    const lkr = Math.max(Math.round((item.lkr * (100 - s.happyPercent)) / 10_000) * 100, 100);
    return { ...item, lkr, was: item.lkr };
  });
}

/** "+LKR 500" */
export const plus = (o: Option) => (o.lkr > 0 ? ` +${rupees(o.lkr)}` : "");
