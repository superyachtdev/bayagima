import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cancelItem } from "../../../order-actions";
import { requireStaff } from "../../../session";
import { payTable } from "../../../table-actions";
import { BillLines } from "@/components/simple/bill-lines";
import { AcceptBill } from "@/components/simple/accept-bill";
import { EasyPage } from "@/components/simple/easy";
import { Sum } from "@/components/simple/pay";
import { W } from "@/components/simple/words";
import { PayBill } from "@/components/staff/pay-bill";
import { PrintButton } from "@/components/staff/print-button";
import { ResultForm } from "@/components/staff/result-form";
import { Slip } from "@/components/staff/slip";
import { Moments } from "@/components/staff/times";
import { getDb } from "@/db";
import { readAccepts } from "@/lib/customer-screen";
import { readSettings } from "@/lib/hotel-settings";
import { readStepsOn } from "@/lib/orders";
import { inRupees } from "@/lib/rupees";
import { isVilla, readTable, readTableBill, titleOf } from "@/lib/tables";

export const metadata: Metadata = { title: "Bill" };

/** The bill of a table, or the tab of the villa’s guests: read it, print it, take the money. */
export default async function TablePage({ params }: PageProps<"/staff/simple/tables/[id]">) {
  const who = await requireStaff("orders");
  const db = getDb();
  const { id } = await params;
  const table = await readTable(db, id);
  if (!table) redirect("/staff/simple/tables");
  const [bill, settings] = await Promise.all([readTableBill(db, table), readSettings(db)]);
  const [accepts, steps] = await Promise.all([readAccepts(db, bill, id), readStepsOn(db, id)]);
  const villa = isVilla(table);
  const rate = settings.rupees;
  const isBack = bill.owedCents < 0;

  return (
    <EasyPage who={who} title={W.spot(titleOf(table))} back={villa ? "/staff/simple/tabs" : "/staff/simple/tables"}>
      <BillLines
        bills={[bill]}
        steps={steps}
        currency={table.currency}
        rate={rate}
        action={(line) => {
          const [order, item] = line.orderLine?.split(":") ?? [];
          return (
            order &&
            bill.owedCents !== 0 && (
              <ResultForm action={cancelItem}>
                <input type="hidden" name="order" value={order} />
                <input type="hidden" name="line" value={item} />
                <button className="plain small" aria-label={W.added(line.what)}>
                  {W.takeOff}
                </button>
              </ResultForm>
            )
          );
        }}
      />
      <Moments
        all={[
          { what: W.customerAccepted, at: accepts.guestAt, who: "" },
          { what: W.staffAccepted, at: accepts.staffAt, who: accepts.staffWho },
          { what: W.noScreenUsed, at: accepts.skippedAt, who: accepts.skippedWho },
        ].filter((m) => m.at)}
      />
      {bill.owedCents === 0 ? (
        <p className="good">{W.allPaid}</p>
      ) : (
        <>
          <Sum bill={bill} currency={table.currency} rate={rate} />
          {isBack && !who.can.includes("payments") ? (
            <p className="bad">{W.askManager}</p>
          ) : !villa && !accepts.isReady ? (
            <AcceptBill id={id} accepts={accepts} />
          ) : (
            <PayBill
              id={id}
              bill={bill}
              currency={table.currency}
              lkr={inRupees(bill, rate)}
              action={payTable}
            />
          )}
        </>
      )}
      <div className="easy__turns">
        <PrintButton label={W.printBill} />
        {bill.owedCents > 0 && (
          <Link href={`/staff/simple/order?tab=${id}`} className="as-button plain">
            {W.orderMore}
          </Link>
        )}
        <Link href="/staff/simple" className="as-button plain">
          {W.home}
        </Link>
      </div>
      <Slip booking={table} bills={[bill]} settings={settings} />
    </EasyPage>
  );
}
