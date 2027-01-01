"use client";

import { useState } from "react";
import { pickLanguage } from "@/app/staff/team-actions";
import { LANGUAGES, type Language } from "@/lib/language";

type Props = {
  now: Language;
  /** Where the screen that asks who is there goes on. Left out, the language is for whoever is clocked in. */
  next?: string;
};

/** Each language by its own name, so that everyone finds theirs. */
export function LanguagePicker({ now, next }: Props) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="languages" role="group" aria-label="Language">
      {LANGUAGES.map(({ code, name }) => (
        <button
          key={code}
          type="button"
          className="plain"
          lang={code}
          aria-pressed={code === now}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await pickLanguage(code, !next);
              // A new page, so that nothing on it keeps the old words.
              if (next) location.assign(next);
              else location.reload();
            } catch {
              // No internet, so the language stays as it is.
              setBusy(false);
            }
          }}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
