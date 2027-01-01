"use client";

import { useState } from "react";

export function CopyButton({ text, children }: { text: string; children: string }) {
  const [said, setSaid] = useState("");
  return (
    <>
      <button
        type="button"
        onClick={() =>
          navigator.clipboard.writeText(text).then(
            () => setSaid("Copied."),
            () => setSaid("Your browser did not allow it. Open the script below and copy it by hand."),
          )
        }
      >
        {children}
      </button>{" "}
      <span role="status">{said}</span>
    </>
  );
}
