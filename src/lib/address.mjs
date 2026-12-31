// The site's own address. Plain JavaScript, because worker.mjs uses it before Next.js starts.

/** Pages of the old bayagima.com that search engines and guests may still have. */
const OLD_PAGES = {
  "/index.php": "/",
  "/about.php": "/villa",
  "/gallery.php": "/villa",
  "/rooms.php": "/villa#rooms",
  "/contact.php": "/#contact",
};

/** Other services have these saved at the first address, and may not follow a redirect. */
const STAYS_PUT = ["/stripe", "/calendar/", "/clock", "/messages/"];

/**
 * `SITE_URL` as "https://bayagima.com", however it was typed. Null until the site has its real
 * address.
 * @param {string | undefined} setting
 * @returns {string | null}
 */
export function mainAddress(setting) {
  const typed = setting?.trim();
  if (!typed) return null;
  try {
    return new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`).origin;
  } catch {
    return null;
  }
}

/**
 * Where to send a visitor who came to an old page, or to another address of the site, such as
 * www. Null when they are in the right place.
 * @param {Request} request
 * @param {string | undefined} setting `SITE_URL`
 * @returns {Response | null}
 */
export function redirect(request, setting) {
  // A form that was open during the move must still arrive.
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const url = new URL(request.url);
  const page = OLD_PAGES[url.pathname];
  const main = mainAddress(setting);
  const isElsewhere =
    main !== null && url.origin !== main && !STAYS_PUT.some((path) => url.pathname.startsWith(path));
  if (!page && !isElsewhere) return null;

  // Joined as text, because new URL("//other.site", main) would leave our site.
  const to = (isElsewhere ? main : url.origin) + (page ?? url.pathname + url.search);
  // Browsers remember a 301. Not for a whole address, so that SITE_URL can be taken back.
  return new Response(null, { status: isElsewhere ? 302 : 301, headers: { location: to } });
}
