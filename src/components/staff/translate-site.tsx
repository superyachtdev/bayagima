"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { findMissing, translateSome } from "@/app/staff/settings/website/actions";
import { asKey, isWords, textsIn } from "@/lib/words";

const PAGES = ["/", "/villa", "/hotel", "/reserve", "/reserve/hotel"];
const AT_ONCE = 20;

/** Reads the website in this browser, the way a guest sees it. */
async function readSite(): Promise<string[]> {
  const found = new Set<string>();
  const read = async (address: string) => {
    const answer = await fetch(address, { credentials: "omit" });
    if (!answer.ok) return null;
    const page = new DOMParser().parseFromString(await answer.text(), "text/html");
    for (const text of textsIn(page.body)) {
      const { key } = asKey(text.nodeValue!);
      if (isWords(key)) found.add(key);
    }
    return page;
  };
  for (const address of PAGES) await read(address);
  // The list of rooms, and the form after choosing one, only show for some dates.
  const day = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10);
  const rooms = await read(`/reserve/hotel?arrive=${day(60)}&leave=${day(63)}`);
  const choose = rooms?.querySelector("a[href*='room=']")?.getAttribute("href");
  if (choose) await read(choose.split("#")[0]);
  return [...found];
}

/** Has the AI translate what is new on the website, a few texts at a time. */
export function TranslateSite({ language, name }: { language: string; name: string }) {
  const router = useRouter();
  const [state, setState] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setState("Reading the website…");
    const missing = await findMissing(language, await readSite());
    if (missing.length === 0) return setState("Everything is translated already.");
    let done = 0;
    let failed = 0;
    for (let i = 0; i < missing.length; i += AT_ONCE) {
      setState(`Translating, ${i} of ${missing.length}…`);
      const count = await translateSome(language, missing.slice(i, i + AT_ONCE));
      done += count ?? 0;
      failed = count === null ? failed + 1 : 0;
      // The AI is down or used up for today, so asking on would not help.
      if (failed === 2) break;
    }
    setState(
      done === missing.length
        ? `Done, ${done} texts.`
        : `${done} of ${missing.length} texts are done. The rest stay in English. Press again to try them once more.`,
    );
    router.refresh();
  };
  return (
    <p>
      <button
        type="button"
        className="plain"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          run()
            .catch(() => setState("That didn’t work. Please try again."))
            .finally(() => setBusy(false));
        }}
      >
        Translate what is new into {name}
      </button>{" "}
      <span role="status">{state}</span>
    </p>
  );
}
