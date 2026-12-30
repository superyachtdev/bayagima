/**
 * Amounts of stock, in thousandths of the unit. This file also runs in the browser.
 */
export type Unit = "g" | "ml" | "piece";
export const UNITS: Record<Unit, string> = { g: "grams", ml: "millilitres", piece: "pieces" };

const digits = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** "750 ml", "1.5 kg" or "12". */
export function amountText(amount: number, unit: Unit): string {
  const n = amount / 1000;
  if (unit === "piece") return digits(n);
  if (Math.abs(n) < 1000) return `${digits(n)} ${unit}`;
  return `${digits(n / 1000)} ${unit === "g" ? "kg" : "l"}`;
}

/** The same with how many packs that is: "2.1 l (3 × bottle)". */
export function withPacks(amount: number, of: { unit: Unit; pack: string; packSize: number }) {
  const text = amountText(amount, of.unit);
  if (!of.pack || of.packSize === 0 || amount <= 0) return text;
  return `${text} (${digits(Math.round((amount / of.packSize) * 10) / 10)} × ${of.pack})`;
}

/** What someone typed, such as "1,500" or "0.25". Null if it isn't an amount. Empty is nothing. */
export function readAmount(typed: string): number | null {
  const text = typed.trim().replace(/,(?=\d{3}(\D|$))/g, "");
  if (text === "") return 0;
  if (!/^(\d{1,7}(\.\d{0,3})?|\.\d{1,3})$/.test(text)) return null;
  return Math.round(Number(text) * 1000);
}
