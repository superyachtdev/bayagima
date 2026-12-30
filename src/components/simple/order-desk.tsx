import { OrderSteps } from "./order-steps";
import { W } from "./words";
import { NoRate } from "@/components/staff/no-rate";
import { getDb, type Db } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { guestsInHouse } from "@/lib/front-desk";
import { readSettings } from "@/lib/hotel-settings";
import { readMenu } from "@/lib/orders";
import { readPortions, type Place } from "@/lib/stock";
import { hasEnded, openVillaTabs, readOpenBills, readOwed, titleOf } from "@/lib/tables";

type Props = {
  /** Who it is for, if that is known: `for`, `room` or `tab`. */
  query: Record<string, string | string[] | undefined>;
  simple: boolean;
};

/** The menu of one place, with how many of each its stock is enough for. */
async function readGroups(db: Db, place: Place) {
  const [menu, portions] = await Promise.all([readMenu(db, place), readPortions(db, place)]);
  const groups = (["drinks", "food"] as const).map((kind) => ({
    name: W[kind],
    items: menu
      .filter((item) => item.kind === kind)
      .map(({ id, name, about, kind, category, photo, lkr, soldOut }) => ({
        id,
        name,
        about,
        kind,
        category,
        photo,
        lkr,
        soldOut,
        left: portions.get(id),
      })),
  }));
  return groups.filter((group) => group.items.length > 0);
}

/** Everything that taking an order needs, for the simple page and the normal one. */
export async function OrderDesk({ query, simple }: Props) {
  const db = getDb();
  const { rupees: rate } = await readSettings(db);
  const [stays, tables, villa, hotelMenu, villaMenu] = await Promise.all([
    guestsInHouse(db, todayInSriLanka()),
    readOpenBills(db, rate),
    openVillaTabs(db).then((open) => readOwed(db, open, rate)),
    readGroups(db, "hotel"),
    readGroups(db, "villa"),
  ]);
  if (!rate) return <NoRate />;
  return (
        <OrderSteps
          stays={stays.map(({ booking, room, allergies }) => ({
            id: booking.id,
            room: room.name,
            name: booking.name,
            allergies,
          }))}
          menus={{ hotel: hotelMenu, villa: villaMenu }}
          tables={tables.map(({ table, owed }) => ({ id: table.id, name: table.name, owed }))}
          villa={villa.map(({ table, owed }) => ({
            id: table.id,
            name: titleOf(table),
            owed,
            ended: hasEnded(table),
          }))}
          rate={rate}
          start={query.for === "outside" || query.for === "villa" ? query.for : undefined}
          room={typeof query.room === "string" ? query.room : undefined}
          tab={typeof query.tab === "string" ? query.tab : undefined}
          simple={simple}
        />
  );
}
