import { Suspense } from "react";
import { getDb } from "@/db";
import { nameOf } from "@/lib/bookings";
import { getServices } from "@/lib/offer";
import { money } from "@/lib/rates";
import { readStuckRefunds } from "@/lib/refunds";

/** Refunds that guests have not got, which someone has to do something about. */
export function StuckRefunds() {
  return (
    <Suspense>
      <Stuck />
    </Suspense>
  );
}

async function Stuck() {
  const db = getDb();
  const services = getServices(db);
  if (!services) return null;
  const stuck = await readStuckRefunds(services.stripe, db).catch((error) => {
    console.error("Could not read refunds:", nameOf(error));
    return [];
  });
  if (stuck.length === 0) return null;
  return (
    <div className="bad">
      <p>These refunds have not reached the guest:</p>
      <ul>
        {stuck.map(({ booking: b, state }) => (
          <li key={b.id}>
            {b.reference}, {b.name}, {money(b.refundedCents, b.currency)}.{" "}
            {state === "waiting"
              ? "Stripe is holding it, usually because your balance there is too low. Add money to the balance in Stripe. After 45 days the refund fails."
              : "It failed. Pay the guest in another way, such as by bank."}
          </li>
        ))}
      </ul>
    </div>
  );
}
