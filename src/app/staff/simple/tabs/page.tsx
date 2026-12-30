import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { TabList } from "@/components/simple/tab-list";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { formatDay, type Day } from "@/lib/dates";
import { readSettings } from "@/lib/hotel-settings";
import { money } from "@/lib/rates";
import { rupees } from "@/lib/rupees";
import { openTabs } from "@/lib/running-tabs";
import { openVillaTabs, paidTables, readOwed } from "@/lib/tables";

export const metadata: Metadata = { title: "Running tabs" };

/** What guests in the house and in the villa have ordered and not paid yet. */
export default async function TabsPage() {
  const who = await requireStaff("orders");
  const db = getDb();
  const { rupees: rate } = await readSettings(db);
  const [rooms, villa, paid] = await Promise.all([
    openTabs(db, rate),
    openVillaTabs(db).then((open) => readOwed(db, open, rate)),
    paidTables(db, "villa"),
  ]);
  const since = (day: Day) => formatDay(day, { day: "numeric", month: "long" });
  const tabs = [
    ...villa.map(({ table: t, owed }) => ({
      href: `/staff/simple/tables/${t.id}`,
      name: t.name,
      about: `${owed}. ${W.since(since(t.startsOn))}`,
      label: W.villaLabel,
    })),
    ...rooms.map(({ booking, room, cents, lkr }) => ({
      href: `/staff/simple/tabs/${booking.id}`,
      name: room.name,
      about: `${booking.name}. ${rate ? rupees(lkr) : money(cents, booking.currency)}`,
    })),
  ];
  return (
    <EasyPage who={who} title={W.tabs} about={W.tabsHelp} back="/staff/simple">
      {tabs.length === 0 ? (
        <p>{W.noTabs}</p>
      ) : (
        <TabList tabs={tabs} />
      )}
      {paid.length > 0 && (
        <details className="easy__more">
          <summary>{W.paidVilla}</summary>
          <ul className="list">
            {paid.map((t) => (
              <li key={t.id}>
                <Link href={`/staff/simple/tables/${t.id}`} prefetch={false}>
                  {t.name}, {since(t.startsOn)}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </EasyPage>
  );
}
