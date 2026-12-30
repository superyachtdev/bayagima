import type { Metadata } from "next";
import Link from "next/link";
import { sendOrder } from "../../order-actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { NoRate } from "@/components/staff/no-rate";
import { OrderLines } from "@/components/staff/order-lines";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { guestsInHouse } from "@/lib/front-desk";
import { readSettings } from "@/lib/hotel-settings";
import { readMenu } from "@/lib/orders";
import { readPortions } from "@/lib/stock";

export const metadata: Metadata = { title: "New order" };

/** For staff at the pool, on their phone. */
export default async function NewOrderPage() {
  const who = await requireStaff("orders");
  const db = getDb();
  const [stays, dishes, { rupees: rate }, portions] = await Promise.all([
    guestsInHouse(db, todayInSriLanka()),
    readMenu(db),
    readSettings(db),
    readPortions(db),
  ]);
  const menu = dishes.map((item) => ({ ...item, left: portions.get(item.id) }));
  const groups = [
    { name: "Drinks", items: menu.filter((item) => item.kind === "drinks") },
    { name: "Food", items: menu.filter((item) => item.kind === "food") },
  ];

  return (
    <>
      <Bar who={who} here="/staff/orders" />
      <main>
        <Head
          title="New order"
          about="It goes on the guest’s room bill. For the villa or a table, use the buttons."
        >
          <Link href="/staff/orders" className="as-button plain">
            Back to the orders
          </Link>
          <Link href="/staff/simple/order?for=villa" className="as-button">
            The Villa
          </Link>
          <Link href="/staff/simple/order?for=outside" className="as-button">
            Outside guest
          </Link>
        </Head>
        {!rate ? (
          <NoRate />
        ) : stays.length === 0 ? (
          <p>
            Nobody is checked in, so there is no room to charge. For others, choose The Villa or Outside guest.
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
            <OrderLines groups={groups} rate={rate} />
          </ResultForm>
        )}
      </main>
    </>
  );
}
