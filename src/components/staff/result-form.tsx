"use client";

import { startTransition, useActionState, type ReactNode } from "react";
import type { LoginResult } from "@/app/staff/actions";

type Props = {
  action: (previous: LoginResult, form: FormData) => Promise<LoginResult>;
  className?: string;
  children: ReactNode;
};

/** A form that says how it went, and shows a new login once. */
export function ResultForm({ action, className, children }: Props) {
  const [result, run, pending] = useActionState(action, null);
  return (
    <form
      action={run}
      className={className}
      onSubmit={(event) => {
        // React empties a form after its action. Staff keep what they typed, in case it failed.
        event.preventDefault();
        const { submitter } = event.nativeEvent as SubmitEvent;
        const form = new FormData(event.currentTarget, submitter);
        startTransition(() => run(form));
      }}
    >
      <fieldset disabled={pending}>{children}</fieldset>
      {result && !pending && (
        <div role={result.ok ? "status" : "alert"} className={result.ok ? "good" : "bad"}>
          <p>{result.message}</p>
          {"password" in result && (
            <>
              <p>
                Username: <code>{result.username}</code>
                <br />
                Password: <code>{result.password}</code>
              </p>
              <p>Copy it now. It won’t be shown again.</p>
            </>
          )}
        </div>
      )}
    </form>
  );
}
