"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

export function CancelButton({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button className="go" disabled={pending}>
      {pending ? "Cancelling…" : children}
    </button>
  );
}
