"use client";

import { useRef, useState } from "react";
import { makeMenuPhoto } from "@/app/staff/order-actions";

type Props = {
  /** What gets a photo, one after the other. */
  items: { id: number; name: string }[];
  label: string;
};

/** After this many failures in a row, the next would fail too. */
const MOST_FAILURES = 3;

/** Has photos made with AI, and shows how far it is. */
export function MakePhotos({ items, label }: Props) {
  const [now, setNow] = useState<string>();
  const [end, setEnd] = useState<{ ok: boolean; message: string }>();
  const stop = useRef(false);

  async function make() {
    stop.current = false;
    setEnd(undefined);
    let made = 0;
    let failures = 0;
    let problem = "";
    for (const { id, name } of items) {
      if (stop.current || failures === MOST_FAILURES) break;
      setNow(items.length > 1 ? `${made + 1} of ${items.length}: ${name}` : "Making the photo…");
      try {
        const result = await makeMenuPhoto(id);
        if (result?.ok) {
          made += 1;
          failures = 0;
          continue;
        }
        problem = result?.message ?? "";
      } catch {
        problem = "The connection was lost. Please try again.";
      }
      failures += 1;
    }
    setNow(undefined);
    const count = items.length > 1 ? `${made} of ${items.length} photos made. ` : "";
    setEnd({ ok: !problem, message: problem ? count + problem : count || "The photo is made." });
  }

  return (
    <div>
      {now ? (
        <p role="status">
          {now}{" "}
          {items.length > 1 && (
            <button type="button" className="plain" onClick={() => (stop.current = true)}>
              Stop
            </button>
          )}
        </p>
      ) : (
        items.length > 0 && (
          <button type="button" className="plain" onClick={make}>
            {label}
          </button>
        )
      )}
      {end && !now && (
        <p role={end.ok ? "status" : "alert"} className={end.ok ? "good" : "bad"}>
          {end.message}
        </p>
      )}
    </div>
  );
}
