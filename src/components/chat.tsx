"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChatBox, type Step } from "./chat-box";

/** Things a guest needs to press or fill in while booking. */
const NEEDED = "main :is(a, button, input, select, textarea, label, fieldset, iframe)";
/** The question also stays off the price. */
const NEEDED_OR_PRICE = `${NEEDED}, main dl`;

const CROSS = "M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z";
const BUBBLE =
  "M5 3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-7l-5 4v-4H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zm2 5v1.6h10V8zm0 3.6v1.6h7v-1.6z";

/** With its words, and as only the sign. The same as in site.css. */
const WIDE = 170;
const ROUND = 56;
/** How long someone looks at the checkout before we ask, and where we note that we did. */
const ASK_AFTER = 5_000;
const ASKED = "asked-for-questions";

const wasAsked = () => {
  try {
    return sessionStorage.getItem(ASKED) !== null;
  } catch {
    return false;
  }
};
const noteAsked = () => {
  try {
    sessionStorage.setItem(ASKED, "1");
  } catch {
    // Then it asks again on the next page.
  }
};

/** Where guests choose dates and pay. A booking that is paid has an address of the same kind. */
const isCheckout = (path: string) =>
  path === "/reserve" || path === "/reserve/hotel" || document.querySelector(".pay") !== null;

type Spot = { left: number; right: number; top: number; bottom: number };
const covers = (spot: Spot, things = NEEDED) =>
  [...document.querySelectorAll(things)].some((thing) => {
    const { left, right, top, bottom, width } = thing.getBoundingClientRect();
    return (
      width > 0 && left < spot.right && right > spot.left && top < spot.bottom && bottom > spot.top
    );
  });

/**
 * The button to write to us. While booking it gets smaller, or steps aside, when it would cover
 * something to press. There it also asks once if the guest has any questions.
 */
export function Chat() {
  const pathname = usePathname();
  const button = useRef<HTMLButtonElement>(null);
  const prompt = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<"wide" | "round" | "none">("wide");
  const [isAsking, setAsking] = useState(false);
  const [canAsk, setCanAsk] = useState(false);

  useEffect(() => {
    if (!pathname.startsWith("/reserve")) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const { right, bottom, top } = button.current!.getBoundingClientRect();
      const of = (width: number) => ({ left: right - width, right, top, bottom });
      const now = !covers(of(WIDE)) ? "wide" : !covers(of(ROUND)) ? "round" : "none";
      setRoom(now);
      // Its full size, as it may still be growing. It grows out of its right bottom corner.
      const ask = prompt.current;
      const at = ask?.getBoundingClientRect();
      const spot = at && { ...at.toJSON(), left: at.right - ask!.offsetWidth, top: at.bottom - ask!.offsetHeight };
      setCanAsk(now !== "none" && !!spot && !covers(spot, NEEDED_OR_PRICE));
    };
    const soon = () => (frame ||= requestAnimationFrame(look));
    soon();
    window.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    // Steps of the booking open and close without any scrolling.
    const observer = new ResizeObserver(soon);
    observer.observe(document.body);
    const timer = setTimeout(() => {
      if (wasAsked() || !isCheckout(pathname)) return;
      setAsking(true);
      soon();
    }, ASK_AFTER);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      window.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
      observer.disconnect();
      setRoom("wide");
      setAsking(false);
      setCanAsk(false);
    };
  }, [pathname]);

  const [open, setOpen] = useState<Step | null>(null);
  const close = useCallback(() => {
    setOpen(null);
    button.current?.focus({ preventScroll: true });
  }, []);
  const stopAsking = () => {
    noteAsked();
    setAsking(false);
  };
  const start = (step: Step) => {
    stopAsking();
    setOpen(step);
  };

  return (
    <>
      {open && <ChatBox close={close} first={open} />}
      {isAsking && !open && (
        <div ref={prompt} className={canAsk ? "chat-ask" : "chat-ask chat--away"} role="status">
          <button type="button" onClick={() => start("ask")}>
            Do you have any questions?
          </button>
          <button type="button" className="chat-ask__no" aria-label="No, thanks" onClick={stopAsking}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={CROSS} />
            </svg>
          </button>
        </div>
      )}
      <button
        ref={button}
        type="button"
        className={["chat", room === "round" && "chat--round", room === "none" && !open && "chat--away"]
          .filter(Boolean)
          .join(" ")}
        aria-expanded={!!open}
        aria-controls="chat"
        onClick={() => (open ? setOpen(null) : start("ways"))}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={open ? CROSS : BUBBLE} />
        </svg>
        <span>{open ? "Close" : "Message us"}</span>
      </button>
    </>
  );
}
