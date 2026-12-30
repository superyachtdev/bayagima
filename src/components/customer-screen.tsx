"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ScreenView } from "@/lib/customer-view";
import logo from "@/photos/logo.png";

const LIVE = "/outsideguest-tab/live";

const Logo = () => (
  <Image src={logo} alt="Bayagima" className="screen__logo" sizes="520px" loading="eager" />
);

/** Shows what staff put on it, by itself: a bill to accept, a thank-you, or only our name. */
export function CustomerScreen({ first }: { first: ScreenView }) {
  const [view, setView] = useState(first);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  // Only the latest question counts, so an old answer can’t bring back an old screen.
  const asked = useRef(0);

  const ask = useCallback(async (init?: RequestInit) => {
    const turn = ++asked.current;
    const response = await fetch(LIVE, {
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
      ...init,
    });
    if (!response.ok) throw new Error(String(response.status));
    const answer: { view: ScreenView; version: string } = await response.json();
    if (turn !== asked.current) return;
    // A new version of the site, at a moment when nobody is reading.
    if (answer.version !== process.env.PAGE_VERSION && answer.view.show === "idle") {
      location.reload();
      return;
    }
    setView(answer.view);
  }, []);

  const pause = view.show === "bill" || view.show === "thanks" ? 3000 : 5000;
  useEffect(() => {
    if (sending) return;
    // Without a connection it keeps what it shows and tries again.
    const look = () => {
      if (document.visibilityState === "visible") void ask().catch(() => {});
    };
    const timer = setInterval(look, pause);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [ask, pause, sending]);

  // Keeps the iPad from going dark.
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    const keep = () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      navigator.wakeLock.request("screen").then(
        (next) => (lock = next),
        () => {},
      );
    };
    keep();
    document.addEventListener("visibilitychange", keep);
    document.addEventListener("click", keep);
    return () => {
      document.removeEventListener("visibilitychange", keep);
      document.removeEventListener("click", keep);
      void lock?.release().catch(() => {});
    };
  }, []);

  if (view.show === "idle") {
    return (
      <main className="screen screen--idle">
        <Logo />
      </main>
    );
  }
  if (view.show === "setup") {
    return (
      <main className="screen screen--idle">
        <Logo />
        <a href="/staff/sign-in?for=screen">Staff: set up this screen</a>
      </main>
    );
  }
  if (view.show === "thanks") {
    return (
      <main className="screen screen--idle" role="status">
        <Logo />
        <h1>Thank you for dining at Bayagima</h1>
      </main>
    );
  }

  const { seen } = view;
  const accept = async () => {
    setSending(true);
    setFailed(false);
    try {
      await ask({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seen }),
      });
    } catch {
      setFailed(true);
    }
    setSending(false);
  };
  return (
    <main className="screen">
      <Logo />
      <h1>Your bill</h1>
      <p>{view.name}</p>
      <ul>
        {view.lines.map((line) => (
          <li key={line.id}>
            <span>
              {line.what}
              <small className="screen__when">{line.when}</small>
            </span>
            <Price {...line} />
          </li>
        ))}
        {view.paid && (
          <li>
            <span>Already paid</span>
            <Price {...view.paid} />
          </li>
        )}
        <li className="screen__total">
          <span>{view.paid ? "Still to pay" : "Total"}</span>
          <Price {...view.toPay} />
        </li>
      </ul>
      <div className="screen__end">
        {view.accepted ? (
          <p role="status">Thank you. One moment, please.</p>
        ) : (
          <>
            <button type="button" onClick={accept} disabled={sending}>
              Accept
            </button>
            <p role={failed ? "alert" : undefined}>
              {failed
                ? "That didn’t work. Please try again."
                : "Is something not right? Please tell us before you accept."}
            </p>
          </>
        )}
      </div>
    </main>
  );
}

const Price = ({ main, small }: { main: string; small: string }) => (
  <span className="screen__price">
    {main}
    {small && <small>{small}</small>}
  </span>
);
