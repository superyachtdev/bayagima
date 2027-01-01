/** What we tell Google about visits that come from ads. Used in the browser and by the settings page. */

/**
 * Where the law, and Google's own rules, want a yes before cookies that count ads: the EU with its
 * far-away parts, Iceland, Liechtenstein and Norway, the UK with its islands, and Switzerland. We
 * don't ask anyone, so there it all stays off. See
 * https://www.google.com/about/company/user-consent-policy-help/
 */
const MUST_ASK = new Set(
  (
    "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE " +
    "AX GF GP MQ YT RE MF IS LI NO GB UK GI GG JE IM CH"
  ).split(" "),
);

/** False too when Cloudflare doesn't know the country ("XX"), or someone hides it with Tor ("T1"). */
export const mayCountAds = (country: string | null | undefined) =>
  /^[A-Z]{2}$/.test(country ?? "") && country !== "XX" && !MUST_ASK.has(country!);

/** The address of a booking opens it, so it never leaves the page. */
export const isPrivate = (path: string) => /^\/(reserve\/booking|news)\//.test(path);

const shownPath = (path: string) =>
  isPrivate(path) ? path.split("/").slice(0, path.startsWith("/news") ? 2 : 3).join("/") : path;

/** What Google adds to an address when someone clicks an ad, and what names the ad. */
const FROM_ADS = /^(gclid|gbraid|wbraid|gad_source|gad_campaignid|utm_(source|medium|campaign|content|term|id))$/;

/** Only those parts of an address. Anything else in it, such as dates, stays with us. */
export function adCode(search: string): string {
  const kept = [...new URLSearchParams(search)].filter(([name]) => FROM_ADS.test(name));
  return new URLSearchParams(kept).toString();
}

/** Whether an address is the one that a click on a Google ad opens. */
export const isAdClick = (search: string) =>
  [...new URLSearchParams(search).keys()].some((name) => /^(gclid|gbraid|wbraid|gad_source)$/.test(name));

/** A page as Google may see it. */
export const shownAddress = (origin: string, path: string, code = "") =>
  origin + shownPath(path) + (code && !isPrivate(path) ? `?${code}` : "");

export type Sold = { reference: string; value: number; currency: string; email: string };

/**
 * An email as Google compares it: written one way, then scrambled with SHA-256, so the address
 * itself never leaves. See https://support.google.com/google-ads/answer/13258081
 */
export async function scrambled(email: string): Promise<string> {
  const [typed, host = ""] = email.trim().toLowerCase().split("@");
  const name = /^g(oogle)?mail\.com$/.test(host) ? typed.replaceAll(".", "") : typed;
  const sum = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${name}@${host}`));
  return [...new Uint8Array(sum)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A booking as Google Ads wants it, which needs the label, or as Analytics does. */
export function saleEvent(tag: string, label: string, sold: Sold): [name: string, what: object] {
  const what = { value: sold.value, currency: sold.currency, transaction_id: sold.reference };
  return tag.startsWith("AW-") && label
    ? ["conversion", { send_to: `${tag}/${label}`, ...what }]
    : ["purchase", what];
}

/**
 * Reads the id and the label as people copy them from Google, where both often stand together as
 * "AW-123456789/AbC-D_efG", on its own or in a whole piece of code. Returns what is wrong as a sentence.
 */
export function readGoogleTag(id: string, label: string): { googleTag: string; adsLabel: string } | string {
  const clean = (text: string) => /AW-\w+\/[\w-]+/i.exec(text)?.[0] ?? text.replace(/["'\s]/g, "");
  const both = [clean(id), clean(label)].map((text) => text.split("/"));
  const ids = both.flatMap((parts, i) => (parts.length > 1 || i === 0 ? [parts[0]] : [])).filter(Boolean);
  const labels = both.flatMap((parts, i) => (parts.length > 1 ? [parts[1]] : i === 1 ? parts : [])).filter(Boolean);
  const googleTag = (ids[0] ?? "").toUpperCase();
  const adsLabel = labels[0] ?? "";
  if (ids.some((other) => other.toUpperCase() !== googleTag)) return "The label belongs to another id. Please copy both from the same place.";
  if (labels.some((other) => other !== adsLabel)) return "There are two different labels. Please leave one out.";
  if (!/^((G|AW)-[A-Z0-9]{4,20})?$/.test(googleTag)) return "Google’s id starts with G- or AW-.";
  if (!/^[\w-]{0,60}$/.test(adsLabel)) return "The label only has letters, numbers, - and _.";
  if (adsLabel && !googleTag.startsWith("AW-")) return "A label needs the id from Google Ads, which starts with AW-.";
  return { googleTag, adsLabel };
}
