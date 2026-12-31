"use client";

import { useEffect, useState } from "react";
import { askPushKey, setPhone } from "@/app/staff/help/actions";

type State = "looking" | "impossible" | "blocked" | "off" | "on" | "busy" | "failed";

/** Turns notes on this phone or computer on and off. */
export function PhoneNotes() {
  const [state, setState] = useState<State>("looking");

  useEffect(() => {
    const look = async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return "impossible";
      if (Notification.permission === "denied") return "blocked";
      const worker = await navigator.serviceWorker.getRegistration("/staff");
      return (await worker?.pushManager.getSubscription()) ? "on" : "off";
    };
    look().then(setState, () => setState("impossible"));
  }, []);

  const turnOn = async (): Promise<State> => {
    if ((await Notification.requestPermission()) !== "granted") return "blocked";
    await navigator.serviceWorker.register("/staff/sw.js", { scope: "/staff" });
    const worker = await navigator.serviceWorker.ready;
    const key = await askPushKey();
    const joined = await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    });
    return (await setPhone(joined.endpoint, true)) ? "on" : "failed";
  };
  const turnOff = async (): Promise<State> => {
    const worker = await navigator.serviceWorker.getRegistration("/staff");
    const joined = await worker?.pushManager.getSubscription();
    if (joined) {
      await setPhone(joined.endpoint, false);
      await joined.unsubscribe();
    }
    return "off";
  };
  const go = (work: () => Promise<State>) => {
    setState("busy");
    work().then(setState, () => setState("failed"));
  };

  if (state === "looking") return null;
  if (state === "impossible") {
    return <p>This browser can’t show notes. On an iPhone, put the app on the home screen first and open it from there.</p>;
  }
  if (state === "blocked") {
    return <p>Notes from us are blocked on this phone. Allow them in its settings, then open this page again.</p>;
  }
  return (
    <>
      <p>
        {state === "on"
          ? "This phone gets a note for a new booking, a message, a request or an order from a table."
          : "Get a note on this phone for a new booking, a message, a request or an order from a table."}{" "}
        Only what your login may see.
      </p>
      {state === "failed" && <p className="bad">That didn’t work. Please try again.</p>}
      <button
        type="button"
        className={state === "on" ? "plain" : undefined}
        disabled={state === "busy"}
        onClick={() => go(state === "on" ? turnOff : turnOn)}
      >
        {state === "busy" ? "One moment…" : state === "on" ? "Turn notes off" : "Turn notes on"}
      </button>
    </>
  );
}
