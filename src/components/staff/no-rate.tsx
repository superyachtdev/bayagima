import Link from "next/link";

/** Shown where rupees are needed and nobody has entered the exchange rate. */
export const NoRate = ({ maySet }: { maySet: boolean }) => (
  <p className="bad">
    The exchange rate for rupees is missing.{" "}
    {maySet ? (
      <Link href="/staff/settings#rate">Enter it in Settings</Link>
    ) : (
      "Please ask a manager to enter it in Settings"
    )}
    .
  </p>
);
