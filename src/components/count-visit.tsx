"use client";

import { useEffect, useSyncExternalStore } from "react";
import { isAdClick } from "@/lib/ad-tags";
import type { Seen } from "@/lib/checkout";

/**
 * Counts how far visits get on the way to a booking. Nothing is kept in the browser, so this needs no
 * question. The layout loads this file with the first page, and it stays until the page is loaded
 * again.
 */

const fromAd = typeof location !== "undefined" && isAdClick(location.search);
const counted = new Set<string>();

export function count(stay: Seen["stay"], step: Seen["step"]) {
  const key = `${stay} ${step}`;
  // Programs that steer a browser say so here.
  if (counted.has(key) || navigator.webdriver) return;
  // Chrome can load the page before someone clicks, and then it is no visit yet.
  if ((document as { prerendering?: boolean }).prerendering) {
    document.addEventListener("prerenderingchange", () => count(stay, step), { once: true });
    return;
  }
  counted.add(key);
  const seen: Seen = { stay, step, fromAd };
  // Under /staff, because only there the browser says that it belongs to someone who works here.
  void fetch("/staff/count", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(seen),
    // It still arrives when they leave the page.
    keepalive: true,
  }).catch(() => {});
}

/** Counts a step when it comes on the page. Shows nothing. */
export function CountVisit({ stay, step }: Pick<Seen, "stay" | "step">) {
  useEffect(() => count(stay, step), [stay, step]);
  return null;
}

const never = () => () => {};
/** Whether this visit began with a click on a Google ad. */
export const useFromAd = () => useSyncExternalStore(never, () => fromAd, () => false);
