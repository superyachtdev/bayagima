import { OrderSteps } from "./order-steps";
import { W } from "./words";
import { NoRate } from "@/components/staff/no-rate";
import { getDb, type Db } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { guestsInHouse } from "@/lib/front-desk";
import { menuNow } from "@/lib/dish";
import { readSettings, type HotelSettings } from "@/lib/hotel-settings";
import { readMenu, type MenuItem } from "@/lib/orders";
import { readPortions, type Place } from "@/lib/stock";
import { hasEnded, openVillaTabs, readOpenBills, readOwed, titleOf } from "@/lib/tables";

type Props = {
  /** Who it is for, if that is known: `for`, `room` or `tab`, with `bill` after a split. */
  query: Record<string, string | string[] | undefined>;
  simple: boolean;
};

/** The menu of one place, with how many of each its stock is enough for. */
async function readGroups(db: Db, place: Place, settings: HotelSettings) {
  const [all, portions] = await Promise.all([readMenu(db, place), readPortions(db, place)]);
  const menu = place === "hotel" ? menuNow(all, settings) : all;
  const groups = (["drinks", "food"] as const).map((kind) => ({
    name: W[kind],
    items: menu
      .filter((item) => item.kind === kind)
      .map(({ id, name, about, kind, category, photo, lkr, was, soldOut, choices }: MenuItem & { was?: number }) => ({
        id,
        name,
        about,
        kind,
        category,
        photo,
        lkr,
        was,
        choices,
        soldOut,
        left: portions.get(id),
      })),
  }));
  return groups.filter((group) => group.items.length > 0);
}

/** Everything that taking an order needs, for the simple page and the normal one. */
export async function OrderDesk({ query, simple }: Props) {
  const db = getDb();
  const settings = await readSettings(db);
  const { rupees: rate } = settings;
  const [stays, tables, villa, hotelMenu, villaMenu] = await Promise.all([
    guestsInHouse(db, todayInSriLanka()),
    readOpenBills(db, rate),
    openVillaTabs(db).then((open) => readOwed(db, open, rate)),
    readGroups(db, "hotel", settings),
    readGroups(db, "villa", settings),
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
          plan={settings.tables}
          number={typeof query.table === "string" ? query.table.slice(0, 20) : undefined}
          start={query.for === "outside" || query.for === "villa" ? query.for : undefined}
          room={typeof query.room === "string" ? query.room : undefined}
          tab={typeof query.tab === "string" ? query.tab : undefined}
          bill={typeof query.bill === "string" ? query.bill : undefined}
          simple={simple}
        />
  );
}
