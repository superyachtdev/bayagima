import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "../../session";
import { Big, EasyPage } from "@/components/simple/easy";
import { TablePlan } from "@/components/simple/table-plan";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { owedOf } from "@/lib/bills";
import { formatTime } from "@/lib/dates";
import { readSettings } from "@/lib/hotel-settings";
import { billName } from "@/lib/table-plan";
import { paidTables, readOpenBills } from "@/lib/tables";

export const metadata: Metadata = { title: "Outside guests" };

/** The tables that have to pay, and the ones that did. */
export default async function TablesPage() {
  const who = await requireStaff("orders");
  const db = getDb();
  const { rupees: rate, tables: plan } = await readSettings(db);
  const [open, paid] = await Promise.all([readOpenBills(db, rate), paidTables(db)]);
  // Those on the plan are there already.
  const onPlan = new Set(plan.map((t) => billName(t.name).toLowerCase()));
  const seen = new Set<string>();
  const listed = open.toReversed().filter(({ table }) => {
    const name = table.name.toLowerCase();
    // The plan has room for one bill at a table, the newest.
    if (!onPlan.has(name) || seen.has(name)) return true;
    seen.add(name);
    return false;
  });
  return (
    <EasyPage who={who} title={W.outsideGuests} about={W.tablesHelp} back="/staff/simple">
      {plan.length > 0 && (
        <TablePlan
          tables={plan}
          open={open.map(({ table, owed }) => ({ id: table.id, name: table.name, owed }))}
        />
      )}
      {open.length === 0 && <p>{W.noTables}</p>}
      <div className="bigs">
        {listed.map(({ table: t, owed }) => (
          <Big key={t.id} href={`/staff/simple/tables/${t.id}`} name={t.name}>
            {owedOf(t) > 0 ? W.payTitle(owed) : W.backTitle(owed)}
            {`. ${W.since(formatTime(t.createdAt))}`}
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
                  {t.name}, {W.paidAt(formatTime(t.paidAt))}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </EasyPage>
  );
}
