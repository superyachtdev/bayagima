import type { Metadata } from "next";
import { requireStaff } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { OrderSteps } from "@/components/simple/order-steps";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { guestsInHouse } from "@/lib/front-desk";
import { readMenu } from "@/lib/orders";

export const metadata: Metadata = { title: "Take an order" };

export default async function OrderPage() {
  const who = await requireStaff("orders");
  const db = getDb();
  const [stays, menu] = await Promise.all([guestsInHouse(db, todayInSriLanka()), readMenu(db)]);
  const groups = (["drinks", "food"] as const).map((kind) => ({
    name: W[kind],
    items: menu
      .filter((item) => item.kind === kind)
      .map(({ id, name, about, cents, soldOut }) => ({ id, name, about, cents, soldOut })),
  }));
  return (
    <EasyPage who={who} title={W.takeOrder}>
      {stays.length === 0 ? (
        <p className="bad">{W.nobodyHere}</p>
      ) : (
        <OrderSteps
          stays={stays.map(({ booking, room, allergies }) => ({
            id: booking.id,
            room: room.name,
            name: booking.name,
            allergies,
          }))}
          groups={groups.filter((group) => group.items.length > 0)}
          currency={stays[0].booking.currency}
        />
      )}
    </EasyPage>
  );
}
