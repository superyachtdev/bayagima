import { languageIn } from "./whose-language.mjs";

/**
 * The language of simple mode, which each person chooses. It stands in a cookie, so that the server
 * and the browser write the same words. On a shared device it changes with whoever clocks in, and
 * `team.language` remembers it for them. `npm run dev` skips `worker.mjs`, so the server only knows
 * English there. Use `npm run preview`.
 */
export const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "si", name: "සිංහල" },
  { code: "ta", name: "தமிழ்" },
] as const;
export type Language = (typeof LANGUAGES)[number]["code"];

export const isLanguage = (value: unknown): value is Language =>
  LANGUAGES.some((l) => l.code === value);

export const LANGUAGE_COOKIE = "staff-language";

/** The language to write in now, on the server and in the browser. */
export function language(): Language {
  if (typeof document !== "undefined") {
    const kept = document.cookie.split("; ").find((c) => c.startsWith(`${LANGUAGE_COOKIE}=`));
    return languageIn(kept?.split("=")[1], location.pathname) as Language;
  }
  // The same place as the property, see `place.ts`. There is nothing while the site is built.
  const context = (globalThis as Record<symbol, { env?: { STAFF_LANGUAGE?: Language } } | undefined>)[
    Symbol.for("__cloudflare-context__")
  ];
  return context?.env?.STAFF_LANGUAGE ?? "en";
}
