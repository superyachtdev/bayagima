"use client";

import { useActionState, type ReactNode } from "react";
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
    <form action={run} className={className}>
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
