// Runs before the site, see `worker.mjs`. `src/lib/language.ts` explains how it fits together.

/**
 * The language in the value of the cookie, for a page with this address. "si" counts on all staff
 * pages and "si.simple" only in simple mode.
 */
export function languageIn(value, pathname) {
  const [, language, only] = /^(si|ta)(\.simple)?$/.exec(value ?? "") ?? [];
  if (!language || !/^\/staff(\/|$)/.test(pathname)) return "en";
  return only && !/^\/staff\/(simple|clock-in)(\/|$)/.test(pathname) ? "en" : language;
}

/** The same settings, with the language of whoever asks. */
export function inLanguage(request, env) {
  const kept = /(?:^|; )staff-language=([\w.]+)/.exec(request.headers.get("cookie") ?? "")?.[1];
  const language = languageIn(kept, new URL(request.url).pathname);
  return language === "en" ? env : { ...env, STAFF_LANGUAGE: language };
}
