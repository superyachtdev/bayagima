"use client";

import { useEffect, useState } from "react";
import { sendOrder } from "@/app/staff/order-actions";
import { W } from "./words";

/**
 * Orders that were taken while there was no internet. They wait on this iPad, and leave by
 * themselves as soon as it is back. Each has its number, so one that did arrive is not made twice.
 */
type Late = { id: string; what: string; at: number; fields: [string, string][]; problem?: string };
const KEY = "late-orders";
const CHANGED = "late-orders-changed";
const AGAIN = 10_000;

function read(): Late[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as Late[];
  } catch {
    return [];
  }
}
function write(all: Late[]) {
  localStorage.setItem(KEY, JSON.stringify(all));
  window.dispatchEvent(new Event(CHANGED));
}

/** Throws if this browser can't keep it. */
export function keepForLater(form: FormData, what: string) {
  const fields = [...form].map(([name, value]) => [name, String(value)] as [string, string]);
  const id = String(form.get("order"));
  write([...read().filter((o) => o.id !== id), { id, what, at: Date.now(), fields }]);
}

let isSending = false;
async function sendAll() {
  if (isSending || !navigator.onLine) return;
  isSending = true;
  try {
    for (const order of read().filter((o) => !o.problem)) {
      const form = new FormData();
      for (const [name, value] of order.fields) form.set(name, value);
      form.set("late", "on");
      const answer = await sendOrder(null, form);
      // Another may have been added while this one was on its way.
      write(
        read().flatMap((o) =>
          o.id !== order.id ? [o] : answer?.ok ? [] : [{ ...o, problem: answer?.message ?? "" }],
        ),
      );
    }
  } catch {
    // Still no connection. It tries again.
  } finally {
    isSending = false;
  }
}

/** Nothing, unless an order waits. */
export function LateOrders() {
  const [late, setLate] = useState<Late[]>([]);
  useEffect(() => {
    const look = () => setLate(read());
    const go = () => void sendAll();
    const first = setTimeout(() => {
      look();
      go();
    });
    const timer = setInterval(go, AGAIN);
    window.addEventListener("online", go);
    window.addEventListener(CHANGED, look);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("online", go);
      window.removeEventListener(CHANGED, look);
    };
  }, []);
  if (late.length === 0) return null;
  return (
    <div className="bad late" role="status">
      <b>{W.lateTitle(late.length)}</b>
      <p>{W.lateHelp}</p>
      <ul>
        {late.map((o) => (
          <li key={o.id}>
            {o.what}
            {o.problem !== undefined && (
              <>
                <br />
                <b>{W.lateProblem}</b> {o.problem}{" "}
                <button
                  type="button"
                  className="plain small"
                  onClick={() => write(read().filter((l) => l.id !== o.id))}
                >
                  {W.lateRemove}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
