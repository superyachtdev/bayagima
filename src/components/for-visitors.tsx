"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { adCode, isPrivate, saleEvent, scrambled, shownAddress, type Sold } from "@/lib/ad-tags";
import { count } from "./count-visit";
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

/** The ad someone came from. */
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

/** Tells the counting below that this booking is paid. Shows nothing. */
export function Sale({ reference, value, currency, email }: Sold) {
  useEffect(() => {
    putSold({ reference, value, currency, email });
    return () => putSold(null);
  }, [reference, value, currency, email]);
  return null;
}

/** The page that tells Google about a booking, see `countSale`. */
const COUNTED_AT = "/reserve/booked";
const TO_COUNT = "booking-to-count";

/**
 * Google's script reads the address of the page by itself, whatever we tell it, and the address of
 * a booking opens it. So it never runs there. Once a booking is paid, this goes to a page that
 * anyone may see, tells Google from there, and comes straight back.
 */
function countSale(sale: Sold) {
  const counted = (kept.read(SOLD) ?? "").split(",").filter(Boolean);
  if (counted.includes(sale.reference)) return;
  try {
    sessionStorage.setItem(TO_COUNT, JSON.stringify({ sale, back: location.pathname }));
    localStorage.setItem(SOLD, [...counted, sale.reference].slice(-20).join());
  } catch {
    // Without a note of it, this would go back and forth forever.
    return;
  }
  location.replace(COUNTED_AT);
}

/** The booking to tell Google about, once, and the page to go back to. */
function takeSale(): { sale: Sold; back: string } | null {
  try {
    const found = JSON.parse(sessionStorage.getItem(TO_COUNT) ?? "null");
    sessionStorage.removeItem(TO_COUNT);
    return found && isPrivate(found.back) ? found : null;
  } catch {
    return null;
  }
}

export function ForVisitors() {
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    cameFrom ||= adCode(location.search);
    // Guests who open their own booking are not new visitors.
    if (!isPrivate(location.pathname) && location.pathname !== COUNTED_AT) count("site", "opened");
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
  interface Navigator {
    /** Set by browsers that ask websites not to share anything for ads. */
    globalPrivacyControl?: boolean;
  }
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
  // Someone turned it off in the privacy policy, or said no when we still asked. Some browsers say it for them.
  const [isOff] = useState(() => kept.read(COUNTING) === "no" || !!navigator.globalPrivacyControl);
  const last = useRef("");
  const sale = useSyncExternalStore(watchSold, () => sold, () => null);

  useEffect(() => {
    if (isOff) return;
    if (isPrivate(pathname)) {
      // The scripts stay when someone comes here from another page, until the page loads again.
      if (window.gtag || window.fbq) location.reload();
      else if (sale && googleTag) countSale(sale);
      return;
    }
    if (last.current === pathname) return;
    // The ad belongs to the first page we count, also if they were quick to open another one.
    // Google's script looks for it in the address bar too.
    const code = last.current ? "" : cameFrom;
    if (code && !adCode(location.search)) {
      const { search, hash } = location;
      history.replaceState(history.state, "", `${pathname}${search ? `${search}&` : "?"}${code}${hash}`);
    }
    const here = shownAddress(location.origin, pathname, code);
    if (googleTag && !window.gtag) {
      window.dataLayer = [];
      // Google reads the arguments object itself, not an array.
      window.gtag = function () {
        // eslint-disable-next-line prefer-rest-params
        window.dataLayer!.push(arguments);
      };
      // This only runs where nobody has to be asked, see `mayCountAds`. We count what ads bring,
      // and don't show ads to the same people again, so that stays off.
      window.gtag("consent", "default", {
        ad_storage: "granted",
        analytics_storage: "granted",
        ad_user_data: "granted",
        ad_personalization: "denied",
      });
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
    window.gtag?.("event", "page_view", { page_location: here });
    if (metaPixel) {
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

    const paid = pathname === COUNTED_AT ? takeSale() : null;
    if (!paid) return;
    const goBack = () => location.replace(paid.back);
    const tell = () => {
      const [name, what] = saleEvent(googleTag, adsLabel, paid.sale);
      window.gtag?.("event", name, { ...what, event_callback: goBack });
    };
    // Some browsers block Google, and then it never answers.
    setTimeout(goBack, 2500);
    if (!googleTag.startsWith("AW-") || !paid.sale.email) return tell();
    // Google Ads compares this with the accounts of people who clicked the ad.
    void scrambled(paid.sale.email)
      .then((code) => window.gtag?.("set", "user_data", { sha256_email_address: code }), () => {})
      .then(tell);
  }, [isOff, pathname, sale, googleTag, adsLabel, metaPixel]);

  return null;
}

/** Google's and Meta's own cookies, which can sit on bayagima.com or on www.bayagima.com. */
function dropAdCookies() {
  const { hostname } = location;
  for (const cookie of document.cookie.split("; ")) {
    const name = cookie.split("=")[0];
    if (!/^_(gcl|ga|gid|gat|fbp|fbc)/.test(name)) continue;
    for (const place of ["", `; domain=${hostname}`, `; domain=.${hostname.split(".").slice(-2).join(".")}`]) {
      document.cookie = `${name}=; max-age=0; path=/${place}`;
    }
  }
}

/** The switch in the privacy policy. */
export function AdCookies() {
  const [state, setState] = useState<"on" | "off" | "never" | "stuck" | null>(null);
  useEffect(() => {
    void fetch("/visitors")
      .then((answer) => answer.json() as Promise<Settings>)
      .then(
        ({ googleTag, metaPixel }) => {
          if ((!googleTag && !metaPixel) || navigator.globalPrivacyControl) setState("never");
          else setState(kept.read(COUNTING) === "no" ? "off" : "on");
        },
        () => {},
      );
  }, []);
  if (!state) return null;
  const choose = (said: "yes" | "no") => {
    kept.write(COUNTING, said);
    if (kept.read(COUNTING) !== said) return setState("stuck");
    if (said === "no") dropAdCookies();
    // A script that is running only stops when the page loads again.
    location.reload();
  };
  return (
    <p role="status">
      {state === "never" && "Ad cookies are off for you."}
      {state === "stuck" && "Your browser can’t remember this. Please block cookies in its settings instead."}
      {state === "on" && (
        <button type="button" className="go" onClick={() => choose("no")}>
          Turn ad cookies off
        </button>
      )}
      {state === "off" && (
        <>
          Ad cookies are off in this browser.{" "}
          <button type="button" className="ln" onClick={() => choose("yes")}>
            Turn them on
          </button>
        </>
      )}
    </p>
  );
}
