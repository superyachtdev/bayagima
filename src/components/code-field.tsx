"use client";

import { useState, useTransition } from "react";
import { checkVillaCode } from "@/app/(site)/reserve/actions";

export type Code = { code: string; percent: number };

type Props = {
  /** The code in use. */
  code: Code | null;
  /** The stay already has a larger discount. */
  isBeaten: boolean;
  onCode: (code: Code | null) => void;
};

/** Where a guest types a discount code. It sits inside the booking form but is not sent with it. */
export function CodeField({ code, isBeaten, onCode }: Props) {
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  const [pending, startChecking] = useTransition();

  const check = () => {
    if (!typed.trim() || pending) return;
    startChecking(async () => {
      const answer = await checkVillaCode(typed).catch(() => null);
      if (answer && typeof answer === "object") {
        setProblem("");
        setTyped("");
        onCode(answer);
      } else if (answer === "wrong") {
        setProblem("That code is not right, or it has ended.");
      } else {
        setProblem("We couldn’t check that. Please try again in a minute.");
      }
    });
  };

  if (code) {
    return (
      <p className="code" role="status">
        {isBeaten
          ? `Your stay already has a larger discount than ${code.code} gives.`
          : `${code.code} takes ${code.percent}% off your nights.`}{" "}
        <button type="button" className="code__off" onClick={() => onCode(null)}>
          Remove code
        </button>
      </p>
    );
  }
  return (
    <details className="code">
      <summary>I have a discount code</summary>
      <div className="code__in">
        <input
          aria-label="Discount code"
          value={typed}
          maxLength={40}
          autoCapitalize="characters"
          autoComplete="off"
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            // Enter would send the whole booking form.
            if (event.key !== "Enter") return;
            event.preventDefault();
            check();
          }}
        />
        <button type="button" className="go" disabled={pending} onClick={check}>
          Apply
        </button>
      </div>
      {problem && <p role="alert">{problem}</p>}
    </details>
  );
}
