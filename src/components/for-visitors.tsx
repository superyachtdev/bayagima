"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LANGUAGES, say, textsIn } from "@/lib/words";

/**
 * Other languages, and counting visits that come from ads. Both do nothing, and show nothing, until
 * the hotel sets them up.
 */

type Settings = { languages: string[]; googleTag: string; metaPixel: string };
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

export function ForVisitors() {
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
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

const load = (src: string) => {
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  document.head.append(script);
};
/** The address of a booking opens it, so it never leaves the page. */
const isPrivate = (path: string) => /^\/(reserve\/booking|news)\//.test(path);
const shown = (path: string) =>
  location.origin + (isPrivate(path) ? path.split("/").slice(0, path.startsWith("/news") ? 2 : 3).join("/") : path);

function Counting({ googleTag, metaPixel }: Settings) {
  const pathname = usePathname();
  const [answer, setAnswer] = useState(() => kept.read(COUNTING));
  const last = useRef("");

  useEffect(() => {
    if (answer !== "yes" || last.current === pathname) return;
    if (googleTag && !window.gtag) {
      window.dataLayer = [];
      // Google reads the arguments object itself, not an array.
      window.gtag = function () {
        // eslint-disable-next-line prefer-rest-params
        window.dataLayer!.push(arguments);
      };
      window.gtag("js", new Date());
      window.gtag("config", googleTag, { send_page_view: false, page_location: shown(pathname) });
      load(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(googleTag)}`);
    }
    window.gtag?.("set", { page_location: shown(pathname), page_referrer: last.current ? shown(last.current) : document.referrer });
    window.gtag?.("event", "page_view", { page_location: shown(pathname) });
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
    const sale = document.querySelector<HTMLDataElement>("[data-sale]");
    if (sale && kept.read(SOLD) !== sale.dataset.sale) {
      kept.write(SOLD, sale.dataset.sale!);
      window.gtag?.("event", "purchase", {
        transaction_id: sale.dataset.sale,
        value: Number(sale.value),
        currency: sale.dataset.currency,
      });
    }
  }, [answer, pathname, googleTag, metaPixel]);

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
        either way. <a href="/privacy">Privacy</a>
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
