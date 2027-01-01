"use client";

import { useEffect } from "react";
import { place } from "@/lib/place";

/**
 * A browser is at one property at a time. When someone opens another one in a second tab, this tab
 * still shows the first, and what they do in it would go to the wrong property. So it loads again,
 * at the latest when they press a button.
 */
export function SamePlace({ slot }: { slot: string }) {
  useEffect(() => {
    const look = (event: Event) => {
      if (place().slot === slot) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      location.assign("/staff/today");
    };
    const events = ["visibilitychange", "focus", "pointerdown", "submit", "click"] as const;
    for (const name of events) window.addEventListener(name, look, true);
    return () => {
      for (const name of events) window.removeEventListener(name, look, true);
    };
  }, [slot]);
  return null;
}
