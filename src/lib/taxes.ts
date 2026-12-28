/** Percentages, such as 18. */
export type TaxRates = { service: number; otherTax: number; vat: number };
/** Four amounts that add up to the price, in cents. */
export type TaxParts = { net: number; service: number; otherTax: number; vat: number };

/**
 * What is inside a price that includes everything. Service charge is on the net price, other
 * taxes on both, and VAT on all of it.
 */
export function taxesInside(cents: number, rates: TaxRates): TaxParts {
  const without = (amount: number, percent: number) => Math.round(amount / (1 + percent / 100));
  const beforeVat = without(cents, rates.vat);
  const beforeTax = without(beforeVat, rates.otherTax);
  const net = without(beforeTax, rates.service);
  return {
    net,
    service: beforeTax - net,
    otherTax: beforeVat - beforeTax,
    vat: cents - beforeVat,
  };
}
