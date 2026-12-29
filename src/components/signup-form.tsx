"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signUp, type SignupState } from "@/app/(site)/hotel/actions";
import { site } from "@/content/site";

const start: SignupState = { status: "idle", email: "" };

export function SignupForm() {
  const [state, action, pending] = useActionState(signUp, start);

  if (state.status === "saved") {
    return (
      <p role="status" className="thanks">
        Thank you. We’ll email {state.email.trim()} when the hotel opens.
      </p>
    );
  }
  return (
    <form action={action}>
      <label htmlFor="hotel-email">Your email</label>
      <input
        id="hotel-email"
        name="email"
        type="email"
        autoComplete="email"
        required
        defaultValue={state.email}
      />
      <div className="trap" aria-hidden="true">
        <input name="website" tabIndex={-1} autoComplete="off" aria-label="Leave this empty" />
      </div>
      {state.status === "invalid" && (
        <p role="alert">Please check your email address.</p>
      )}
      {state.status === "failed" && (
        <p role="alert">
          Sorry, that didn’t save. Please try again, or email {site.email}.
        </p>
      )}
      <button type="submit" className="go go--pale" disabled={pending}>
        Let me know
      </button>
      <p className="fine">
        We’ll only email you about the hotel. See our <Link href="/privacy">privacy policy</Link>.
      </p>
    </form>
  );
}
