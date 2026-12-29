import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { undoLast } from "../../../desk-actions";
import { requireStaff } from "../../../session";
import { Big, Done, EasyPage } from "@/components/simple/easy";
import { Passports } from "@/components/simple/passports";
import { Pay } from "@/components/simple/pay";
import { about } from "@/components/simple/stays";
import { W } from "@/components/simple/words";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { readBills } from "@/lib/bills";
import { todayInSriLanka } from "@/lib/dates";
import { guestsInHouse, readPeople, readStay } from "@/lib/front-desk";
import { readSettings } from "@/lib/hotel-settings";
import { readRoomsToday } from "@/lib/housekeeping";

export const metadata: Metadata = { title: "Guest arriving" };

const LIST = "/staff/simple/arriving";

/** Checking in, one screen after another: the guest, the money, the passports, the key. */
export default async function ArrivePage({
  params,
  searchParams,
}: PageProps<"/staff/simple/arriving/[id]">) {
  const who = await requireStaff("check-in");
  const db = getDb();
  const today = todayInSriLanka();
  const { id } = await params;
  const { step, anyway } = await searchParams;
  const stay = await readStay(db, id);
  if (!stay?.room || stay.booking.status !== "confirmed" || stay.booking.leftAt) redirect(LIST);
  const { booking: b, room } = stay;

  if (b.arrivedAt) {
    return (
      <EasyPage who={who}>
        <Done title={W.isIn(b.name)}>
          <p>{W.giveKey(room.name)}</p>
        </Done>
        <div className="easy__turns">
          <Link href="/staff/simple" className="as-button">
            {W.home}
          </Link>
          {b.startsOn === today && (
            <ResultForm action={undoLast}>
              <input type="hidden" name="id" value={id} />
              <button className="plain">{W.undo}</button>
            </ResultForm>
          )}
        </div>
      </EasyPage>
    );
  }
  if (today < b.startsOn || today > b.endsOn) redirect(LIST);

  const here = `${LIST}/${id}`;
  const skip = anyway === "1";
  const to = (next: string, any = skip) => `${here}?step=${next}${any ? "&anyway=1" : ""}`;

  if (step === "pay") {
    const [{ bills }, { rupees }] = await Promise.all([readBills(db, b), readSettings(db)]);
    return (
      <EasyPage who={who} title={b.name} back={here}>
        <Pay
          booking={b}
          bills={bills}
          can={who.can}
          rate={rupees}
          next={to("passport")}
          later={W.payLater}
        />
      </EasyPage>
    );
  }
  if (step === "passport") {
    const people = await readPeople(db, id);
    const count = Math.min(Math.max(b.adults + b.children, people.length, 1), 12);
    return (
      <EasyPage who={who} title={b.name} back={here}>
        <Passports id={id} count={count} name={b.name} people={people} anyway={skip} />
      </EasyPage>
    );
  }

  const [rooms, inHouse, { bills }] = await Promise.all([
    readRoomsToday(db, today),
    guestsInHouse(db, today),
    readBills(db, b),
  ]);
  const now = rooms.find((r) => r.room.id === room.id);
  const guest = inHouse.find((s) => s.room.id === room.id);
  const next = bills.some((bill) => bill.owedCents !== 0) ? "pay" : "passport";
  return (
    <EasyPage who={who} title={W.isThisGuest} about={W.askName} back={LIST}>
      <div className="card easy__guest">
        <h2>{b.name}</h2>
        <p>{room.name}</p>
        <p>{about(stay)}</p>
        {b.note && <p>“{b.note}”</p>}
      </div>
      {now?.hasGuest ? (
        <>
          <p className="bad">{W.roomNotEmpty(room.name)}</p>
          {guest && (
            <Big
              href={`/staff/simple/leaving/${guest.booking.id}`}
              icon="depart"
              name={W.checkOutFirst}
            >
              {guest.booking.name}
            </Big>
          )}
        </>
      ) : now?.cleaning === "dirty" ? (
        <>
          <p className="bad">
            <b>{W.roomNotClean(room.name)}</b> {W.roomNotCleanHelp}
          </p>
          <Link href={to(next, true)} className="as-button plain">
            {W.checkInAnyway}
          </Link>
        </>
      ) : (
        <Link href={to(next)} className="as-button">
          {W.yesRight}
        </Link>
      )}
    </EasyPage>
  );
}
