import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireStaff } from "../../../../session";
import { EasyPage } from "@/components/simple/easy";
import { SplitForm } from "@/components/simple/split-form";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { readSettings } from "@/lib/hotel-settings";
import { inRupees } from "@/lib/rupees";
import { isUntouched, readPieces } from "@/lib/split";
import { readTable, readTableBills, titleOf } from "@/lib/tables";

export const metadata: Metadata = { title: "Split the bill" };

export default async function SplitPage({ params, searchParams }: PageProps<"/staff/simple/tables/[id]/split">) {
  const who = await requireStaff("orders");
  const db = getDb();
  const { id } = await params;
  const number = Number((await searchParams).bill ?? 1);
  const table = await readTable(db, id);
  if (!table) redirect("/staff/simple/tables");
  const [bills, { rupees: rate }] = await Promise.all([readTableBills(db, table), readSettings(db)]);
  const bill = bills.find((b) => b.number === number);
  if (!bill || bill.owedCents <= 0) redirect(`/staff/simple/tables/${id}`);
  const pieces = (await readPieces(db, bills)).get(number)!;
  const isOnly = bills.length === 1;
  return (
    <EasyPage
      who={who}
      title={W.splitBill}
      about={`${W.spot(titleOf(table))}${isOnly ? "" : `, ${W.billNumber(number)}`}`}
      back={`/staff/simple/tables/${id}${isOnly ? "" : `?bill=${number}`}`}
    >
      <SplitForm
        id={id}
        bill={number}
        owed={{ cents: bill.owedCents, lkr: inRupees(bill, rate)?.owed ?? null }}
        currency={table.currency}
        rate={rate}
        pieces={pieces}
        others={bills.filter((b) => b !== bill && isUntouched(b)).map((b) => b.number)}
      />
    </EasyPage>
  );
}
