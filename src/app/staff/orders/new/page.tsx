import type { Metadata } from "next";
import Link from "next/link";
import { sendOrder } from "../../order-actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { OrderLines } from "@/components/staff/order-lines";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { guestsInHouse } from "@/lib/front-desk";
import { readMenu } from "@/lib/orders";

export const metadata: Metadata = { title: "New order" };

/** For staff at the pool, on their phone. */
export default async function NewOrderPage() {
  const who = await requireStaff("service");
  const db = getDb();
  const [stays, menu] = await Promise.all([guestsInHouse(db, todayInSriLanka()), readMenu(db)]);
  const groups = [
    { name: "Drinks", items: menu.filter((item) => item.kind === "drinks") },
    { name: "Food", items: menu.filter((item) => item.kind === "food") },
  ];

  return (
    <>
      <Bar who={who} here="/staff/orders" />
      <main>
        <Head title="New order" about="It goes on the guest’s room bill.">
          <Link href="/staff/orders" className="as-button plain">
            Back to the orders
          </Link>
        </Head>
        {stays.length === 0 ? (
          <p className="bad">
            Nobody is checked in. Orders go on a room bill, so check them in first.
          </p>
        ) : (
          <ResultForm action={sendOrder} className="card">
            {/* The order has its number before it is sent, so sending it twice makes one order. */}
            <input type="hidden" name="order" value={crypto.randomUUID()} />
            <label>
              Room
              <select name="id" required defaultValue="">
                <option value="" disabled>
                  Choose
                </option>
                {stays.map(({ booking, room, allergies }) => (
                  <option key={booking.id} value={booking.id}>
                    {room.name}, {booking.name}
                    {allergies && ` (allergies: ${allergies})`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Where to bring it
              <input name="place" maxLength={80} placeholder="Pool, bed 4" />
            </label>
            <OrderLines groups={groups} currency={stays[0].booking.currency} />
          </ResultForm>
        )}
      </main>
    </>
  );
}
