"use client";

import { useActionState, type ReactNode } from "react";
import { confirmApp } from "@/app/staff/two-step-actions";

/** Setting up the app. Once it works, the backup codes take the place of the form, one time only. */
export function NewApp({ next, other, children }: { next: string; other: ReactNode; children: ReactNode }) {
  const [result, run, pending] = useActionState(confirmApp, null);

  if (result && "codes" in result) {
    return (
      <>
        <h1>Your app is ready</h1>
        <p>
          Keep these backup codes somewhere that is not your phone, such as on paper. If you lose
          your phone, each one lets you in once.
        </p>
        <ul className="backup">
          {result.codes.map((code) => (
            <li key={code}>
              <code>{code}</code>
            </li>
          ))}
        </ul>
        <p>You won’t see them again.</p>
        <button
          type="button"
          className="plain"
          onClick={() => navigator.clipboard.writeText(result.codes.join("\n"))}
        >
          Copy the codes
        </button>
        {/* A full load, so that the browser forgets this page. */}
        <a href={next} className="as-button">
          I saved them, continue
        </a>
      </>
    );
  }
  return (
    <>
      <form action={run}>
        {children}
        <label>
          The six numbers in the app
          <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} required />
        </label>
        <button disabled={pending}>Continue</button>
        {result && !pending && (
          <p role="alert" className="bad">
            {result.message}
          </p>
        )}
      </form>
      {other}
    </>
  );
}
