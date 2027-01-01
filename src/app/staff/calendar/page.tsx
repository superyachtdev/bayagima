import type { Metadata } from "next";
import { z } from "zod";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Board, type BoardStay } from "@/components/staff/board";
import { lookOf } from "@/components/staff/state";
import { getDb } from "@/db";
import { owedOf } from "@/lib/bills";
import { readFilter } from "@/lib/board-filter";
import { releaseHolds, releaseOldHolds } from "@/lib/bookings";
import { addDays, timeInSriLanka, todayInSriLanka, leavesOn } from "@/lib/dates";
import { staysBetween } from "@/lib/front-desk";
import { HOTEL, readHotel } from "@/lib/hotel";
import { readSettings } from "@/lib/hotel-settings";
import { readRoomsToday } from "@/lib/housekeeping";
import { getServices } from "@/lib/offer";
import { readRoomTypes } from "@/lib/rate-store";
import { rateOf } from "@/lib/rates";

export const metadata: Metadata = { title: "Calendar" };

/** Every hotel room as a row, and every night as a column. */
export default async function CalendarPage({ searchParams }: PageProps<"/staff/calendar">) {
  const who = await requireStaff("bookings");
  const db = getDb();
  const services = getServices(db);
  await (services ? releaseOldHolds(services) : releaseHolds(db));

  const today = todayInSriLanka();
  const query = await searchParams;
  const opened = z.uuid().catch("").parse(query.open);
  const from = z.iso.date().catch(addDays(today, -1)).parse(query.from);
  const length = Number(z.enum(["7", "14", "30"]).catch("14").parse(query.days));
  const [{ types }, rates, clean, { rupees }, found] = await Promise.all([
    readHotel(db),
    readRoomTypes(db, HOTEL),
    readRoomsToday(db, today),
    readSettings(db),
    // From the night before, for guests who leave on the first day.
    staysBetween(db, { start: addDays(from, -1), end: addDays(from, length) }),
  ]);
  const days = Array.from({ length }, (_, i) => addDays(from, i));

  const stays = found.map(
    ({ booking: b, room, allergies, from: start, until: end }): BoardStay => ({
      id: b.id,
      room: `${room.roomTypeId}:${room.unit}`,
      start,
      end,
      arrive: b.startsOn,
      leave: leavesOn(b),
      look: lookOf(b),
      name: b.status === "closed" ? b.note || "Closed" : b.name || "Unfinished booking",
      reference: b.reference,
      guests: b.adults + b.children,
      phone: b.phone,
      note: b.status === "closed" ? "" : b.note,
      allergies: allergies ?? "",
      totalCents: b.totalCents + b.extrasCents,
      owedCents: owedOf(b),
      currency: b.currency,
      until: { day: todayInSriLanka(b.heldUntil), time: timeInSriLanka(b.heldUntil) },
    }),
  );

  return (
    <>
      <Bar who={who} here="/staff/calendar" />
      <main className="wide">
        <Board
          can={who.can}
          rate={rupees}
          key={`${from}${length}${opened}`}
          filter={readFilter(query)}
          opened={opened}
          today={today}
          days={days}
          stays={stays}
          types={types.map((type) => {
            const own = found.filter((s) => s.room.roomTypeId === type.id);
            const price = rates.find((r) => r.room.id === type.id)?.rates;
            return {
              id: type.id,
              name: type.name,
              free: days.map(
                (day) =>
                  type.rooms.length - own.filter((s) => s.from <= day && day < s.until).length,
              ),
              prices: days.map((day) => (price ? rateOf(price, day).nightlyCents : 0)),
              rooms: type.rooms.map((room) => ({
                key: `${type.id}:${room.unit}`,
                name: room.name,
                cleaning: clean.find((r) => r.room.id === room.id)?.cleaning ?? room.cleaning,
              })),
            };
          })}
        />
      </main>
    </>
  );
}
