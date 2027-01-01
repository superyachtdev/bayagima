"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { adCode, isPrivate, saleEvent, scrambled, shownAddress, type Sold } from "@/lib/ad-tags";
import { LANGUAGES, say, textsIn } from "@/lib/words";

/**
 * Other languages, and counting visits that come from ads. Both do nothing, and show nothing, until
 * the hotel sets them up.
 */

type Settings = { languages: string[]; googleTag: string; adsLabel: string; metaPixel: string };
const LANGUAGE = "language";
const COUNTING = "count-visits";
const SOLD = "counted-booking";

/** Browsers can refuse to remember anything. Then each page starts afresh. */
const kept = {
  read: (key: string) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  write: (key: string, value: string) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Then it only counts for this page.
    }
  },
};

/** The ad someone came from. Only in memory, so nothing is kept before they say yes. */
let cameFrom = "";

/** The booking on the page, once it is paid. A payment can finish without loading the page again. */
let sold: Sold | null = null;
const watchers = new Set<() => void>();
const putSold = (now: Sold | null) => {
  sold = now;
  watchers.forEach((tell) => tell());
};
const watchSold = (tell: () => void) => {
  watchers.add(tell);
  return () => void watchers.delete(tell);
};

/** Tells the counting below that this booking was paid. Shows nothing. */
export function Sale({ reference, value, currency, email }: Sold) {
  useEffect(() => {
    putSold({ reference, value, currency, email });
    return () => putSold(null);
  }, [reference, value, currency, email]);
  return null;
}

/** True the first time, so that opening the booking again does not count it again. */
function isFirstTime(reference: string): boolean {
  const counted = (kept.read(SOLD) ?? "").split(",").filter(Boolean);
  if (counted.includes(reference)) return false;
  kept.write(SOLD, [...counted, reference].slice(-20).join());
  return true;
}

export function ForVisitors() {
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    cameFrom ||= adCode(location.search);
    const look = () =>
      void fetch("/visitors")
        .then((answer) => (answer.ok ? answer.json() : null))
        .then(setSettings, () => {});
    // The page itself comes first.
    const timer = setTimeout(look, 300);
    return () => clearTimeout(timer);
  }, []);
  if (!settings) return null;
  return (
    <>
      {settings.languages.length > 0 && <Languages offered={settings.languages} />}
      {(settings.googleTag || settings.metaPixel) && <Counting {...settings} />}
    </>
  );
}

function Languages({ offered }: { offered: string[] }) {
  // This only runs in a browser, once the settings are there.
  const [place] = useState(() => document.getElementById("languages"));
  const [language, setLanguage] = useState(() => {
    const last = kept.read(LANGUAGE);
    return last && offered.includes(last) ? last : "en";
  });

  useEffect(() => {
    if (language === "en") return;
    let watch: MutationObserver | undefined;
    let isOver = false;
    const start = async () => {
      const answer = await fetch(`/visitors/${language}`);
      if (!answer.ok || isOver) return;
      const words = (await answer.json()) as Record<string, string>;
      // What we wrote into each piece, so that our own changes are not taken for new text.
      const ours = new WeakMap<Text, string>();
      const translate = (root: Node) => {
        for (const text of root instanceof Text ? [root] : textsIn(root)) {
          const now = text.nodeValue ?? "";
          if (ours.get(text) === now) continue;
          const said = say(now, words);
          if (said === null || said === now) continue;
          ours.set(text, said);
          text.nodeValue = said;
        }
      };
      document.documentElement.lang = language;
      translate(document.body);
      watch = new MutationObserver((changes) => {
        for (const change of changes) {
          if (change.type === "characterData") {
            const text = change.target as Text;
            if (text.parentElement && textsIn(text.parentElement).includes(text)) translate(text);
          } else change.addedNodes.forEach((node) => node.parentElement && translate(node.parentElement));
        }
      });
      watch.observe(document.body, { subtree: true, childList: true, characterData: true });
    };
    void start().catch(() => {});
    return () => {
      isOver = true;
      watch?.disconnect();
    };
  }, [language]);

  if (!place) return null;
  return createPortal(
    <label className="top__language">
      <span aria-hidden="true">{language.toUpperCase()}</span>
      <select
      aria-label="Language"
      value={language}
      onChange={({ target }) => {
        kept.write(LANGUAGE, target.value);
        // The English is gone from the page by now, so any change starts from a new one.
        if (language === "en") setLanguage(target.value);
        else location.reload();
      }}
    >
      <option value="en">English</option>
      {offered
        .filter((code) => Object.hasOwn(LANGUAGES, code))
        .map((code) => (
          <option key={code} value={code}>
            {LANGUAGES[code].own}
          </option>
        ))}
      </select>
    </label>,
    place,
  );
}

type Tag = ((...what: unknown[]) => void) & { queue?: unknown[]; callMethod?: Tag; loaded?: boolean; version?: string; push?: unknown };
declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Tag;
    fbq?: Tag;
    _fbq?: Tag;
  }
}

/** Where they came from, unless that is one of our own private pages. */
const hidden = (referrer: string) => {
  if (!referrer.startsWith(`${location.origin}/`)) return referrer;
  return shownAddress(location.origin, new URL(referrer).pathname);
};

const load = (src: string) => {
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  document.head.append(script);
};

function Counting({ googleTag, adsLabel, metaPixel }: Settings) {
  const pathname = usePathname();
  const [answer, setAnswer] = useState(() => kept.read(COUNTING));
  const last = useRef("");
  const sale = useSyncExternalStore(watchSold, () => sold, () => null);

  useEffect(() => {
    if (answer !== "yes" || (last.current === pathname && !(sale && !window.gtag))) return;
    // The ad belongs to the first page we count, also if they only said yes a few pages later.
    // Google's script looks for it in the address bar too.
    const code = last.current || isPrivate(pathname) ? "" : cameFrom;
    if (code && !adCode(location.search)) {
      const { search, hash } = location;
      history.replaceState(history.state, "", `${pathname}${search ? `${search}&` : "?"}${code}${hash}`);
    }
    const here = shownAddress(location.origin, pathname, code);
    // On a booking's page it is only there for a booking that was just paid.
    if (googleTag && !window.gtag && (sale || !isPrivate(pathname))) {
      window.dataLayer = [];
      // Google reads the arguments object itself, not an array.
      window.gtag = function () {
        // eslint-disable-next-line prefer-rest-params
        window.dataLayer!.push(arguments);
      };
      // Nothing gets this far without a yes. We asked about counting, not about showing ads to
      // the same people again, so that stays off.
      const off = { ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" };
      window.gtag("consent", "default", off);
      window.gtag("consent", "update", { ...off, ad_storage: "granted", analytics_storage: "granted", ad_user_data: "granted" });
      window.gtag("js", new Date());
      window.gtag("set", { page_location: here });
      window.gtag("config", googleTag, {
        send_page_view: false,
        page_location: here,
        allow_enhanced_conversions: true,
      });
      load(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(googleTag)}`);
    }
    const before = last.current ? shownAddress(location.origin, last.current) : hidden(document.referrer);
    window.gtag?.("set", { page_location: here, page_referrer: before });
    if (!isPrivate(pathname)) window.gtag?.("event", "page_view", { page_location: here });
    // Meta always takes the whole address of a page, so it is left out of the private ones.
    if (metaPixel && !isPrivate(pathname)) {
      if (!window.fbq) {
        const tag: Tag = (...what) => (tag.callMethod ? tag.callMethod(...what) : tag.queue!.push(what));
        tag.queue = [];
        tag.loaded = true;
        tag.version = "2.0";
        tag.push = tag;
        window.fbq = window._fbq = tag;
        // Else it sends the address by itself each time it changes.
        (tag as Tag & { disablePushState?: boolean }).disablePushState = true;
        tag("set", "autoConfig", false, metaPixel);
        tag("init", metaPixel);
        load("https://connect.facebook.net/en_US/fbevents.js");
      }
      window.fbq("track", "PageView");
    }
    last.current = pathname;
  }, [answer, pathname, sale, googleTag, metaPixel]);

  // After the effect above, which gets Google's tag ready.
  useEffect(() => {
    if (answer !== "yes" || !sale || !window.gtag || !isFirstTime(sale.reference)) return;
    const tell = () => window.gtag!("event", ...saleEvent(googleTag, adsLabel, sale));
    if (!googleTag.startsWith("AW-") || !sale.email) return tell();
    // Google Ads compares this with the accounts of people who clicked the ad.
    void scrambled(sale.email)
      .then((code) => window.gtag!("set", "user_data", { sha256_email_address: code }), () => {})
      .then(tell);
  }, [answer, sale, googleTag, adsLabel]);

  // Never while someone is paying or looking at their booking.
  if (answer !== null || isPrivate(pathname)) return null;
  const choose = (said: "yes" | "no") => {
    kept.write(COUNTING, said);
    setAnswer(said);
  };
  return (
    <aside className="consent" aria-label="Counting visits">
      <p>
        May we use cookies to see which of our ads bring people here? The website works the same
        either way. If you book, Google also gets a scrambled form of your email, to match the
        booking to the ad. <a href="/privacy">Privacy</a>
      </p>
      <div>
        <button type="button" onClick={() => choose("no")}>
          No, thanks
        </button>
        <button type="button" onClick={() => choose("yes")}>
          Yes
        </button>
      </div>
    </aside>
  );
}
