import { Suspense } from "react";
import { getDb } from "@/db";
import { VILLA } from "@/lib/availability";
import { nameOf } from "@/lib/bookings";
import { getServices } from "@/lib/offer";
import type { Permission } from "@/lib/permissions";
import { money } from "@/lib/rates";
import { readStuckRefunds } from "@/lib/refunds";

type Props = { can: Permission[] };

/** Refunds that guests have not got, for people who may refund those bookings. */
export function StuckRefunds({ can }: Props) {
  if (!can.includes("villa-refunds") && !can.includes("hotel-refunds")) return null;
  return (
    <Suspense>
      <Stuck can={can} />
    </Suspense>
  );
}

async function Stuck({ can }: Props) {
  const db = getDb();
  const services = getServices(db);
  if (!services) return null;
  const all = await readStuckRefunds(services.stripe, db).catch((error) => {
    console.error("Could not read refunds:", nameOf(error));
    return [];
  });
  const stuck = all.filter(({ booking: b }) =>
    can.includes(b.roomTypeId === VILLA ? "villa-refunds" : "hotel-refunds"),
  );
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
