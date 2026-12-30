import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { addExtra, checkGuestOut, removeLine, undoLast } from "../../../desk-actions";
import { requireStaff } from "../../../session";
import { BillLines } from "@/components/simple/bill-lines";
import { Done, EasyPage } from "@/components/simple/easy";
import { Pay } from "@/components/simple/pay";
import { about, longDay } from "@/components/simple/stays";
import { W } from "@/components/simple/words";
import { PrintButton } from "@/components/staff/print-button";
import { ResultForm } from "@/components/staff/result-form";
import { Slip } from "@/components/staff/slip";
import { readStepsOn } from "@/lib/orders";
import { getDb } from "@/db";
import { owedOf, readBills, readExtras } from "@/lib/bills";
import { todayInSriLanka, leavesOn } from "@/lib/dates";
import { readStay } from "@/lib/front-desk";
import { readSettings } from "@/lib/hotel-settings";
import { stayLength } from "@/lib/rates";
import { both } from "@/lib/rupees";

export const metadata: Metadata = { title: "Guest leaving" };

const LIST = "/staff/simple/leaving";

/** Checking out, one screen after another: the guest, the bill, the money, the key. */
export default async function LeavePage({
  params,
  searchParams,
}: PageProps<"/staff/simple/leaving/[id]">) {
  const who = await requireStaff("check-in");
  const db = getDb();
  const today = todayInSriLanka();
  const { id } = await params;
  const { step } = await searchParams;
  const stay = await readStay(db, id);
  if (!stay?.room || stay.booking.status !== "confirmed" || !stay.booking.arrivedAt) redirect(LIST);
  const { booking: b, room } = stay;
  const hidden = <input type="hidden" name="id" value={id} />;

  const [{ bills }, settings] = await Promise.all([readBills(db, b), readSettings(db)]);
  const rate = settings.rupees;
  const slip = (
    <Slip booking={b} bills={bills} room={`${room.name}, ${stayLength(b)}`} settings={settings} />
  );

  if (b.leftAt) {
    return (
      <EasyPage who={who}>
        <Done title={W.isOut(b.name)}>
          <p>{W.willClean(room.name)}</p>
        </Done>
        <div className="easy__turns">
          <Link href="/staff/simple" className="as-button">
            {W.home}
          </Link>
          <PrintButton label={W.printBill} />
          {who.can.includes("invoices") && (
            <Link href={`/staff/bookings/${id}#bills`} className="as-button plain" prefetch={false}>
              {W.makeInvoice}
            </Link>
          )}
          {b.endsOn >= today && (
            <ResultForm action={undoLast}>
              {hidden}
              <button className="plain">{W.undo}</button>
            </ResultForm>
          )}
        </div>
        {slip}
      </EasyPage>
    );
  }

  const here = `${LIST}/${id}`;
  const say = (cents: number) => both(cents, b.currency, rate);

  if (step === "bill" || step === "pay" || step === "out") {
    const isSettled = bills.every((bill) => bill.owedCents === 0);
    const mayOwe = who.can.includes("leave-owing");

    if (step === "out" && (isSettled || mayOwe)) {
      return (
        <EasyPage
          who={who}
          title={W.readyToLeave}
          about={W.takeKey(room.name)}
          back={`${here}?step=bill`}
        >
          {!isSettled && <p className="bad">{W.payTitle(say(owedOf(b)))}</p>}
          <ResultForm action={checkGuestOut}>
            {hidden}
            {!isSettled && (
              <label className="tick">
                <input type="checkbox" name="owe" required />
                {W.leaveOwing}
              </label>
            )}
            <button>{W.checkOut}</button>
          </ResultForm>
        </EasyPage>
      );
    }
    if (step !== "bill") {
      return (
        <EasyPage who={who} title={b.name} back={`${here}?step=bill`}>
          <Pay
            booking={b}
            bills={bills}
            can={who.can}
            rate={rate}
            next={`${here}?step=out`}
            later={mayOwe ? W.payLater : undefined}
          />
          <div className="easy__turns">
            <PrintButton label={W.printBill} />
          </div>
          {slip}
        </EasyPage>
      );
    }

    const mayAdd = who.can.includes("bills");
    const extras = mayAdd ? await readExtras(db) : [];
    // The first bill without an invoice, or a new one.
    const open =
      bills.find((bill) => !bill.invoice)?.number ?? Math.max(...bills.map((x) => x.number)) + 1;
    return (
      <EasyPage who={who} title={W.theirBill} about={W.billHelp} back={here}>
        <BillLines
          bills={bills}
          steps={await readStepsOn(db, b.id)}
          currency={b.currency}
          rate={rate}
          room={room.name}
          action={(line, bill) =>
            mayAdd &&
            !bill.invoice &&
            line.kind !== "discount" && (
              <ResultForm action={removeLine}>
                {hidden}
                <input type="hidden" name="line" value={line.id} />
                <button className="plain small" aria-label={W.added(line.what)}>
                  {W.takeOff}
                </button>
              </ResultForm>
            )
          }
        />
        {extras.length > 0 && (
          <details className="easy__more">
            <summary>{W.addMissing}</summary>
            <ResultForm action={addExtra}>
              {hidden}
              <input type="hidden" name="bill" value={open} />
              <input type="hidden" name="count" value={1} />
              <div className="picks">
                {extras.map((e) => (
                  <button key={e.id} name="extra" value={e.id} className="plain">
                    + {e.name}, {say(e.cents)}
                  </button>
                ))}
              </div>
            </ResultForm>
          </details>
        )}
        <Link href={`${here}?step=${isSettled ? "out" : "pay"}`} className="as-button">
          {W.billRight}
        </Link>
        <div className="easy__turns">
          <PrintButton label={W.printBill} />
        </div>
        {slip}
      </EasyPage>
    );
  }

  return (
    <EasyPage who={who} title={W.isThisGuest} about={W.askName} back={LIST}>
      <div className="card easy__guest">
        <h2>{b.name}</h2>
        <p>{room.name}</p>
        <p>{about(stay)}</p>
      </div>
      {today < leavesOn(b) && <p className="bad">{W.earlyWarning(longDay(leavesOn(b)))}</p>}
      <Link href={`${here}?step=bill`} className="as-button">
        {W.yesRight}
      </Link>
    </EasyPage>
  );
}
