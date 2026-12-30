import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "../../session";
import { Big, EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { owedOf } from "@/lib/bills";
import { formatDay, todayInSriLanka } from "@/lib/dates";
import { readSettings } from "@/lib/hotel-settings";
import { paidTables, readOpenBills } from "@/lib/tables";

export const metadata: Metadata = { title: "Outside guests" };

/** The tables that have to pay, and the ones that did. */
export default async function TablesPage() {
  const who = await requireStaff("orders");
  const db = getDb();
  const today = todayInSriLanka();
  const { rupees: rate } = await readSettings(db);
  const [open, paid] = await Promise.all([readOpenBills(db, rate), paidTables(db)]);
  return (
    <EasyPage who={who} title={W.outsideGuests} about={W.tablesHelp} back="/staff/simple">
      {open.length === 0 && <p>{W.noTables}</p>}
      <div className="bigs">
        {open.map(({ table: t, owed }) => (
          <Big key={t.id} href={`/staff/simple/tables/${t.id}`} name={t.name}>
            {owedOf(t) > 0 ? W.payTitle(owed) : W.backTitle(owed)}
            {t.startsOn < today &&
              `. ${W.since(formatDay(t.startsOn, { day: "numeric", month: "long" }))}`}
          </Big>
        ))}
      </div>
      <Link href="/staff/simple/order?for=outside" className="as-button">
        {W.newTableOrder}
      </Link>
      <Link href="/staff/simple/screen" className="as-button plain" prefetch={false}>
        {W.screen}
      </Link>
      {paid.length > 0 && (
        <details className="easy__more">
          <summary>{W.paidTables}</summary>
          <ul className="list">
            {paid.map((t) => (
              <li key={t.id}>
                <Link href={`/staff/simple/tables/${t.id}`} prefetch={false}>
                  {t.name}, {formatDay(t.startsOn, { day: "numeric", month: "long" })},{" "}
                  {t.createdAt.toLocaleTimeString("en-GB", {
                    timeZone: "Asia/Colombo",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </EasyPage>
  );
}
