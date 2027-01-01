import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cancelItem } from "../../../order-actions";
import { requireStaff } from "../../../session";
import { payTable, unsplitTable } from "../../../table-actions";
import { BillLines } from "@/components/simple/bill-lines";
import { AcceptBill } from "@/components/simple/accept-bill";
import { Big, EasyPage } from "@/components/simple/easy";
import { Sum } from "@/components/simple/pay";
import { W } from "@/components/simple/words";
import { PayBill } from "@/components/staff/pay-bill";
import { PrintButton } from "@/components/staff/print-button";
import { ResultForm } from "@/components/staff/result-form";
import { Slip } from "@/components/staff/slip";
import { Moments } from "@/components/staff/times";
import { getDb } from "@/db";
import { owedOf } from "@/lib/bills";
import { readAccepts } from "@/lib/customer-screen";
import { readSettings } from "@/lib/hotel-settings";
import { readStepsOn } from "@/lib/orders";
import { money } from "@/lib/rates";
import { inRupees, rupees } from "@/lib/rupees";
import { joinable } from "@/lib/split";
import { isVilla, readTable, readTableBills, titleOf } from "@/lib/tables";

export const metadata: Metadata = { title: "Bill" };

/** The bill of a table, or the tab of the villa’s guests: read it, print it, take the money. A split
 * table first shows its bills, and each of them is a page like this. */
export default async function TablePage({ params, searchParams }: PageProps<"/staff/simple/tables/[id]">) {
  const who = await requireStaff("orders");
  const db = getDb();
  const { id } = await params;
  const table = await readTable(db, id);
  if (!table) redirect("/staff/simple/tables");
  const [bills, settings] = await Promise.all([readTableBills(db, table), readSettings(db)]);
  const isSplit = bills.length > 1;
  const asked = Number((await searchParams).bill);
  const bill = isSplit ? bills.find((b) => b.number === asked) : bills[0];
  const name = W.spot(titleOf(table));
  const list = isVilla(table) ? "/staff/simple/tabs" : "/staff/simple/tables";
  const move = !isVilla(table) && owedOf(table) > 0 && (
    <Link href={`/staff/simple/tables/${id}/move`} className="as-button plain">
      {W.moveTable}
    </Link>
  );
  if (!bill) {
    const say = (cents: number, lkr?: number) =>
      lkr === undefined ? money(Math.abs(cents), table.currency) : rupees(Math.abs(lkr));
    return (
      <EasyPage who={who} title={name} back={list}>
        <div className="bigs">
          {bills.map((b) => {
            const owed = say(b.owedCents, inRupees(b, settings.rupees)?.owed);
            return (
              <Big
                key={b.number}
                href={`/staff/simple/tables/${id}?bill=${b.number}`}
                name={W.billNumber(b.number)}
                plain={b.owedCents === 0}
              >
                {b.owedCents === 0 ? W.billPaid : b.owedCents > 0 ? W.payTitle(owed) : W.backTitle(owed)}
              </Big>
            );
          })}
        </div>
        <div className="easy__turns">
          <PrintButton label={W.printAll} />
          {joinable(bills) && (
            <ResultForm action={unsplitTable}>
              <input type="hidden" name="id" value={id} />
              <button className="plain">
                {bills.some((b) => b.payments.length > 0) ? W.oneBillAgain : W.oneBill}
              </button>
            </ResultForm>
          )}
          {move}
          <Link href="/staff/simple" className="as-button plain">
            {W.home}
          </Link>
        </div>
        <Slip booking={table} bills={bills} settings={settings} />
      </EasyPage>
    );
  }
  const [accepts, steps] = await Promise.all([readAccepts(db, bill, id), readStepsOn(db, id)]);
  const villa = isVilla(table);
  const rate = settings.rupees;
  const isBack = bill.owedCents < 0;

  return (
    <EasyPage
      who={who}
      title={isSplit ? `${name}, ${W.billNumber(bill.number).toLowerCase()}` : name}
      back={isSplit ? `/staff/simple/tables/${id}` : list}
    >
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
            <AcceptBill id={id} bill={bill.number} accepts={accepts} />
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
          <>
            <Link
              href={`/staff/simple/order?tab=${id}${isSplit ? `&bill=${bill.number}` : ""}`}
              className="as-button plain"
            >
              {W.orderMore}
            </Link>
            <Link
              href={`/staff/simple/tables/${id}/split?bill=${bill.number}`}
              className="as-button plain"
            >
              {W.splitBill}
            </Link>
          </>
        )}
        {isSplit ? (
          <Link href={`/staff/simple/tables/${id}`} className="as-button plain">
            {W.backToBills}
          </Link>
        ) : (
          move
        )}
        <Link href="/staff/simple" className="as-button plain">
          {W.home}
        </Link>
      </div>
      <Slip booking={table} bills={[bill]} isSplit={isSplit} settings={settings} />
    </EasyPage>
  );
}
