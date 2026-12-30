import type { Metadata } from "next";
import { requireStaff } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { OrderSteps } from "@/components/simple/order-steps";
import { W } from "@/components/simple/words";
import { NoRate } from "@/components/staff/no-rate";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { guestsInHouse } from "@/lib/front-desk";
import { readSettings } from "@/lib/hotel-settings";
import { readMenu } from "@/lib/orders";
import { readPortions } from "@/lib/stock";
import { readOpenBills } from "@/lib/tables";

export const metadata: Metadata = { title: "Take an order" };

export default async function OrderPage({ searchParams }: PageProps<"/staff/simple/order">) {
  const who = await requireStaff("orders");
  const db = getDb();
  const { rupees: rate } = await readSettings(db);
  const [stays, menu, tables, portions, query] = await Promise.all([
    guestsInHouse(db, todayInSriLanka()),
    readMenu(db),
    readOpenBills(db, rate),
    readPortions(db),
    searchParams,
  ]);
  const groups = (["drinks", "food"] as const).map((kind) => ({
    name: W[kind],
    items: menu
      .filter((item) => item.kind === kind)
      .map(({ id, name, about, lkr, soldOut }) => ({
        id,
        name,
        about,
        lkr,
        soldOut,
        left: portions.get(id),
      })),
  }));
  return (
    <EasyPage who={who} title={W.takeOrder}>
      {!rate ? (
        <NoRate />
      ) : (
        <OrderSteps
          stays={stays.map(({ booking, room, allergies }) => ({
            id: booking.id,
            room: room.name,
            name: booking.name,
            allergies,
          }))}
          groups={groups.filter((group) => group.items.length > 0)}
          tables={tables.map(({ table, owed }) => ({ id: table.id, name: table.name, owed }))}
          rate={rate}
          outside={query.for === "outside"}
          room={typeof query.room === "string" ? query.room : undefined}
          tab={typeof query.tab === "string" ? query.tab : undefined}
        />
      )}
    </EasyPage>
  );
}
