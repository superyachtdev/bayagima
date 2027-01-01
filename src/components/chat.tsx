"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChatBox } from "./chat-box";

/** Things a guest needs to press or fill in while booking. */
const NEEDED = "main :is(a, button, input, select, textarea, label, iframe)";

const CROSS = "M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z";
const BUBBLE =
  "M5 3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-7l-5 4v-4H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zm2 5v1.6h10V8zm0 3.6v1.6h7v-1.6z";

/** The button to write to us. While booking it steps aside when it would cover something to press. */
export function Chat() {
  const pathname = usePathname();
  const button = useRef<HTMLButtonElement>(null);
  const [away, setAway] = useState(false);

  useEffect(() => {
    if (!pathname.startsWith("/reserve")) return;
    let timer = 0;
    const look = () => {
      timer = 0;
      const el = button.current;
      if (!el) return;
      const spot = el.getBoundingClientRect();
      const covers = [...document.querySelectorAll(NEEDED)].some((thing) => {
        const { left, right, top, bottom, width } = thing.getBoundingClientRect();
        return (
          width > 0 &&
          left < spot.right &&
          right > spot.left &&
          top < spot.bottom &&
          bottom > spot.top
        );
      });
      setAway(covers);
    };
    const soon = () => (timer ||= requestAnimationFrame(look));
    soon();
    window.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    // Steps of the booking open and close without any scrolling.
    const observer = new ResizeObserver(soon);
    observer.observe(document.body);
    return () => {
      cancelAnimationFrame(timer);
      window.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
      observer.disconnect();
      setAway(false);
    };
  }, [pathname]);

  const [isOpen, setOpen] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }, []);

  return (
    <>
      {isOpen && <ChatBox close={close} />}
      <button
        ref={button}
        type="button"
        className={away && !isOpen ? "chat chat--away" : "chat"}
        aria-expanded={isOpen}
        aria-controls="chat"
        onClick={() => setOpen(!isOpen)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={isOpen ? CROSS : BUBBLE} />
        </svg>
        <span>{isOpen ? "Close" : "Message us"}</span>
      </button>
    </>
  );
}
