"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** Sent by the home page's film once all of it is here. */
export const FILM_LOADED = "film-loaded";

/**
 * Loads the photos further down the page before the visitor gets there. Browsers wait until a
 * photo is close to the screen, iPhones longest of all, so people who scroll fast saw empty
 * places. It starts after everything on the screen is here, and takes two photos at a time.
 */
export function LoadAhead() {
  const pathname = usePathname();

  useEffect(() => {
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
    if (connection?.saveData) return;
    let left = false;

    async function next() {
      for (;;) {
        const photo = document.querySelector<HTMLImageElement>('img[loading="lazy"]');
        if (left || !photo) return;
        photo.loading = "eager";
        if (photo.complete) continue;
        await new Promise((resolve) => {
          photo.addEventListener("load", resolve, { once: true });
          photo.addEventListener("error", resolve, { once: true });
        });
      }
    }
    let started = false;
    let patience = 0;
    const start = () => {
      if (started || left) return;
      started = true;
      next();
      next();
    };
    const ready = () => {
      if (!document.querySelector(".opening--full video")) return start();
      // The film goes first, unless the visitor is already on the way down.
      window.addEventListener(FILM_LOADED, start);
      window.addEventListener("scroll", start, { passive: true });
      patience = window.setTimeout(start, 8000);
    };
    if (document.readyState === "complete") ready();
    else window.addEventListener("load", ready);

    return () => {
      left = true;
      clearTimeout(patience);
      window.removeEventListener("load", ready);
      window.removeEventListener(FILM_LOADED, start);
      window.removeEventListener("scroll", start);
    };
  }, [pathname]);

  return null;
}
