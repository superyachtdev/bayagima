"use client";

import { useActionState } from "react";
import { signUp, type SignupState } from "@/app/hotel/actions";
import { site } from "@/content/site";

const start: SignupState = { status: "idle", email: "" };

export function SignupForm() {
  const [state, action, pending] = useActionState(signUp, start);

  if (state.status === "saved") {
    return (
      <p role="status" className="thanks">
        Thank you. We will write to {state.email.trim()} when reservations begin.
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
        <p role="alert">That does not look like an email address. Please check it.</p>
      )}
      {state.status === "failed" && (
        <p role="alert">
          We could not save that just now. Please try again, or write to {site.email}.
        </p>
      )}
      <button type="submit" className="go go--pale" disabled={pending}>
        Write to me
      </button>
      <p className="fine">We will only use it to tell you about the hotel.</p>
    </form>
  );
}
