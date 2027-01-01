import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Your stay is booked", robots: { index: false } };

/** Shown for a moment after a payment, see `countSale` in for-visitors.tsx. It knows nothing about the guest. */
export default function BookedPage() {
  return (
    <main className="res in booked">
      <h1>Your stay is booked</h1>
      <p>One moment, we’re opening your booking. Its link is in your email too.</p>
      <Link href="/" className="go">
        Home
      </Link>
    </main>
  );
}
