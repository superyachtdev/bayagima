import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireStaff } from "../../../../session";
import { EasyPage } from "@/components/simple/easy";
import { MoveForm } from "@/components/simple/move-form";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { owedOf, readBills } from "@/lib/bills";
import { readSettings } from "@/lib/hotel-settings";
import { canJoin } from "@/lib/split";
import { isVilla, readOpenBills, readTable } from "@/lib/tables";

export const metadata: Metadata = { title: "Move to another table" };

export default async function MovePage({ params }: PageProps<"/staff/simple/tables/[id]/move">) {
  const who = await requireStaff("orders");
  const db = getDb();
  const { id } = await params;
  const table = await readTable(db, id);
  if (!table || isVilla(table) || owedOf(table) === 0) redirect("/staff/simple/tables");
  const settings = await readSettings(db);
  const [{ bills }, open] = await Promise.all([readBills(db, table), readOpenBills(db, settings.rupees)]);
  return (
    <EasyPage who={who} title={`${W.spot(table.name)}: ${W.moveTable}`} about={W.moveHelp} back={`/staff/simple/tables/${id}`}>
      <MoveForm
        id={id}
        name={table.name}
        plan={settings.tables}
        open={open.filter((o) => o.table.id !== id).map(({ table: t, owed }) => ({ id: t.id, name: t.name, owed }))}
        canJoin={canJoin(bills)}
      />
    </EasyPage>
  );
}
