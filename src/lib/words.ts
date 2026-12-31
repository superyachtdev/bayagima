/**
 * How the website is read in another language: each piece of text on a page is looked up in a list.
 * Numbers are left out of the pieces, so that one translation does for every price and date. Used
 * by the pages of guests and by the page where staff translate.
 */

const NUMBER = /\d+(?:[.,]\d+)*/g;
/** Parts of a page that stay as they are: what guests typed, codes, and legal texts. */
const KEEP = "script, style, noscript, code, textarea, [translate=no], .legal";

export const asKey = (text: string): { key: string; numbers: string[] } => {
  const numbers: string[] = [];
  const key = text
    .replace(/\s+/g, " ")
    .trim()
    .replace(NUMBER, (n) => `#${numbers.push(n)}`);
  return { key, numbers };
};

/** True when there is something to translate, not only a number or a sign. */
export const isWords = (key: string) => key.length <= 1500 && /\p{L}{2}/u.test(key.replace(/#\d+/g, ""));

export function say(text: string, words: Record<string, string>): string | null {
  const { key, numbers } = asKey(text);
  if (!Object.hasOwn(words, key)) return null;
  const [before] = /^\s*/.exec(text)!;
  const [after] = /\s*$/.exec(text)!;
  return before + words[key].replace(/#(\d+)/g, (mark, i) => numbers[Number(i) - 1] ?? mark) + after;
}

/** Every piece of text below this part of a page. */
export function textsIn(root: Node): Text[] {
  const page = root.ownerDocument ?? (root as Document);
  const walker = page.createTreeWalker(root, 4 /* text */);
  const found: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue?.trim() && !node.parentElement?.closest(KEEP)) found.push(node as Text);
  }
  return found;
}

export const LANGUAGES: Record<string, { name: string; own: string }> = {
  de: { name: "German", own: "Deutsch" },
  fr: { name: "French", own: "Français" },
  nl: { name: "Dutch", own: "Nederlands" },
  es: { name: "Spanish", own: "Español" },
  it: { name: "Italian", own: "Italiano" },
  ru: { name: "Russian", own: "Русский" },
  zh: { name: "Chinese (simplified)", own: "中文" },
  ja: { name: "Japanese", own: "日本語" },
  ko: { name: "Korean", own: "한국어" },
  hi: { name: "Hindi", own: "हिन्दी" },
  si: { name: "Sinhala", own: "සිංහල" },
  ta: { name: "Tamil", own: "தமிழ்" },
};
