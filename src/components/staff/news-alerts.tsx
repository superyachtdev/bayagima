import Link from "next/link";
import { solveSiteBooking } from "@/app/staff/rates/sites/actions";
import { ResultForm } from "./result-form";
import { getDb } from "@/db";
import { VILLA } from "@/lib/availability";
import { readSiteProblems } from "@/lib/channels";
import { formatDay, todayInSriLanka } from "@/lib/dates";
import { needsAnswer, readOpenDisputes, reasonOf } from "@/lib/disputes";
import { countWaiting } from "@/lib/inbox";
import type { Permission } from "@/lib/permissions";
import { money } from "@/lib/rates";

/** Payments that a bank wants back, for people who may refund those bookings. */
export async function Disputes({ can, of }: { can: Permission[]; of: "hotel" | "villa" }) {
  if (!can.includes(of === "villa" ? "villa-refunds" : "hotel-refunds")) return null;
  const open = (await readOpenDisputes(getDb())).filter(
    ({ booking }) => (booking?.roomTypeId === VILLA) === (of === "villa"),
  );
  return open.map(({ dispute: d, booking }) => (
    <div className="bad" key={d.id}>
      <b>A guest’s bank wants {money(d.cents, d.currency)} back.</b>{" "}
      {booking ? (
        <Link href={`/staff/bookings/${booking.id}/evidence`}>
          {booking.name}, {booking.reference}
        </Link>
      ) : (
        "We don’t know the booking"
      )}
      : {reasonOf(d)}.{" "}
      {needsAnswer(d)
        ? d.dueBy &&
          `Answer in Stripe by ${formatDay(todayInSriLanka(d.dueBy), { day: "numeric", month: "long" })}, or the money is gone.`
        : "Our answer is in, and the bank is looking at it."}
    </div>
  ));
}

/** Messages that wait, and bookings from other sites that need a person. */
export async function NewsAlerts({ can }: { can: Permission[] }) {
  const db = getDb();
  const [waiting, problems] = await Promise.all([
    can.includes("messages") ? countWaiting(db) : 0,
    can.includes("book") ? readSiteProblems(db) : [],
  ]);
  return (
    <>
      {waiting > 0 && (
        <div className="bad">
          <Link href="/staff/guests/messages">
            {waiting === 1 ? "A guest waits" : `${waiting} guests wait`} for an answer
          </Link>
        </div>
      )}
      {problems.length > 0 && (
        <div className="bad">
          <b>From the booking sites:</b>
          {problems.map((p) => (
            <ResultForm key={p.id} action={solveSiteBooking} className="wish">
              <input type="hidden" name="id" value={p.id} />
              {p.bookingId ? <Link href={`/staff/bookings/${p.bookingId}`}>{p.about}</Link> : p.about}: {p.problem}{" "}
              <button className="plain small">Done</button>
            </ResultForm>
          ))}
        </div>
      )}
    </>
  );
}
