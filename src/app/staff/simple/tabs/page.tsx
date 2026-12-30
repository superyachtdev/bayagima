import type { Metadata } from "next";
import { requireStaff } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { TabList } from "@/components/simple/tab-list";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { readSettings } from "@/lib/hotel-settings";
import { money } from "@/lib/rates";
import { rupees } from "@/lib/rupees";
import { openTabs } from "@/lib/running-tabs";

export const metadata: Metadata = { title: "Running tabs" };

/** What guests in the house have ordered and not paid yet, by room. */
export default async function TabsPage() {
  const who = await requireStaff("orders");
  const db = getDb();
  const { rupees: rate } = await readSettings(db);
  const tabs = await openTabs(db, rate);
  return (
    <EasyPage who={who} title={W.tabs} about={W.tabsHelp} back="/staff/simple">
      {tabs.length === 0 ? (
        <p>{W.noTabs}</p>
      ) : (
        <TabList
          tabs={tabs.map(({ booking, room, cents, lkr }) => ({
            id: booking.id,
            room: room.name,
            name: booking.name,
            total: rate ? rupees(lkr) : money(cents, booking.currency),
          }))}
        />
      )}
    </EasyPage>
  );
}
