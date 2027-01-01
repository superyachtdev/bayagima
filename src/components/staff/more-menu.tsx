"use client";

import { useEffect, useRef } from "react";

/** The last part of the menu. It scrolls to its pages when it opens, because it is at the bottom. */
export function MoreMenu({ open, children }: { open: boolean; children: React.ReactNode }) {
  const box = useRef<HTMLDetailsElement>(null);
  const show = () => {
    if (box.current?.open) box.current.scrollIntoView({ block: "nearest" });
  };
  useEffect(show, []);
  return (
    <details ref={box} className="side__more" open={open} onToggle={show}>
      {children}
    </details>
  );
}
