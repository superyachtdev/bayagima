import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { addExtra, checkGuestOut, removeLine, undoLast } from "../../../desk-actions";
import { requireStaff } from "../../../session";
import { Done, EasyPage } from "@/components/simple/easy";
import { Pay } from "@/components/simple/pay";
import { about, longDay } from "@/components/simple/stays";
import { W } from "@/components/simple/words";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { owedOf, readBills, readExtras } from "@/lib/bills";
import { todayInSriLanka, leavesOn } from "@/lib/dates";
import { readStay } from "@/lib/front-desk";
import { money } from "@/lib/rates";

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
      </EasyPage>
    );
  }

  const here = `${LIST}/${id}`;
  const say = (cents: number) => money(cents, b.currency);

  if (step === "bill" || step === "pay" || step === "out") {
    const { bills } = await readBills(db, b);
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
            next={`${here}?step=out`}
            later={mayOwe ? W.payLater : undefined}
          />
        </EasyPage>
      );
    }

    const mayAdd = who.can.includes("bills");
    const extras = mayAdd ? await readExtras(db) : [];
    // The first bill without an invoice, or a new one.
    const open =
      bills.find((bill) => !bill.invoice)?.number ?? Math.max(...bills.map((x) => x.number)) + 1;
    const owed = owedOf(b);
    return (
      <EasyPage who={who} title={W.theirBill} about={W.billHelp} back={here}>
        <ul className="list card easy__order">
          <li>
            <span>{room.name}</span>
            <span>{say(b.totalCents)}</span>
          </li>
          {bills.flatMap((bill) =>
            bill.charges
              // A line that was taken off, and moving money between bills, would only confuse.
              .filter(
                (line) =>
                  line.kind !== "share" &&
                  line.takesOffId === null &&
                  !bill.charges.some((c) => c.takesOffId === line.id),
              )
              .map((line) => (
                <li key={line.id}>
                  <span>{line.what}</span>
                  <span className="easy__line">
                    {say(line.cents)}
                    {mayAdd && !bill.invoice && line.kind !== "discount" && (
                      <ResultForm action={removeLine}>
                        {hidden}
                        <input type="hidden" name="line" value={line.id} />
                        <button className="plain small" aria-label={W.added(line.what)}>
                          {W.takeOff}
                        </button>
                      </ResultForm>
                    )}
                  </span>
                </li>
              )),
          )}
          <li>
            <span>{W.paid}</span>
            <span>{say(b.paidCents)}</span>
          </li>
          <li>
            <b>{owed < 0 ? W.weOwe : W.toPay}</b>
            <b>{say(Math.abs(owed))}</b>
          </li>
        </ul>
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
