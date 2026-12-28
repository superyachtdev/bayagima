import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { markRate, saveRates, saveTerms } from "../actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { RateCalendar } from "@/components/staff/rate-calendar";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { VILLA } from "@/lib/availability";
import { todayInSriLanka } from "@/lib/dates";
import { HOTEL } from "@/lib/hotel";
import { readRoomType, readRoomTypes } from "@/lib/rate-store";

export const metadata: Metadata = { title: "Rates" };

const plain = (cents: number) => (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);

/** The villa's rates, or one hotel room type's with `?room=`. `?room=hotel` is the first of them. */
export default async function RatesPage({ searchParams }: PageProps<"/staff/rates">) {
  const who = await requireStaff("manager");
  const wanted = (await searchParams).room;
  const hotel = wanted ? await readRoomTypes(getDb(), HOTEL) : [];
  const found = wanted
    ? wanted === HOTEL
      ? hotel[0]
      : hotel.find((type) => type.room.id === wanted)
    : await readRoomType(getDb(), VILLA);
  if (!found) notFound();
  const { room, rates } = found;
  const isVilla = room.id === VILLA;
  const thisRoom = <input type="hidden" name="room" value={room.id} />;
  const currency = room.currency.toUpperCase();

  return (
    <>
      <Bar who={who} here={isVilla ? "/staff/rates" : "/staff/rates?room=hotel"} />
      <main>
        <h1>{room.name}: rates</h1>
        <p>
          Changes show on the website straight away. Bookings already made keep their price.
          {isVilla && " Prices on Airbnb are separate, so change those there."}
        </p>
        {!isVilla && (
          <nav className="kinds" aria-label="Room types">
            {hotel.map((type) => (
              <Link
                key={type.room.id}
                href={`/staff/rates?room=${type.room.id}`}
                aria-current={type.room.id === room.id ? "page" : undefined}
              >
                {type.room.name}
              </Link>
            ))}
          </nav>
        )}

        <h2>Prices</h2>
        <ResultForm key={`prices-${room.id}`} action={saveRates} className="row">
          {thisRoom}
          <label>
            Off-peak, per night ({currency})
            <input name="offPeak" inputMode="decimal" required defaultValue={plain(room.offPeakCents)} />
          </label>
          <label>
            Peak, per night ({currency})
            <input name="peak" inputMode="decimal" required defaultValue={plain(room.peakCents)} />
          </label>
          <label>
            Cleaning, per stay ({currency})
            <input
              name="cleaning"
              inputMode="decimal"
              required
              defaultValue={plain(room.cleaningCents)}
            />
          </label>
          <label>
            Shortest stay (nights)
            <input name="minNights" type="number" min={1} max={60} required defaultValue={room.minNights} />
          </label>
          <label>
            Book at least this many days ahead
            <input name="noticeDays" type="number" min={0} max={365} required defaultValue={room.noticeDays} />
          </label>
          {!isVilla && (
            <>
              <label>
                Longer stays: nights needed (0 for no offer)
                <input
                  name="longStayNights"
                  type="number"
                  min={0}
                  max={90}
                  required
                  defaultValue={room.longStayNights}
                />
              </label>
              <label>
                Longer stays: percent off every night
                <input
                  name="longStayPercent"
                  type="number"
                  min={0}
                  max={90}
                  required
                  defaultValue={room.longStayPercent}
                />
              </label>
            </>
          )}
          <button>Save prices</button>
        </ResultForm>

        <h2>Peak and off-peak dates</h2>
        <p>
          Every night is off-peak until you mark it. Click the first and the last night, then press a
          button.
        </p>
        <ResultForm key={`dates-${room.id}`} action={markRate}>
          {thisRoom}
          {!isVilla && (
            <label className="tick">
              <input type="checkbox" name="all" defaultChecked />
              Mark peak and off-peak for every hotel room type together
            </label>
          )}
          <RateCalendar today={todayInSriLanka()} rates={rates} />
        </ResultForm>

        <h2>Booking on the website</h2>
        {!isVilla && <p>This part is the same for every hotel room type.</p>}
        <ResultForm action={saveTerms}>
          {thisRoom}
          <label>
            Cancellation terms. Guests agree to these before they pay
            <textarea name="terms" rows={4} maxLength={2000} defaultValue={room.terms} />
          </label>
          <label className="tick">
            <input type="checkbox" name="bookable" defaultChecked={room.bookable} />
            Take bookings on the website
          </label>
          <button>Save</button>
        </ResultForm>
      </main>
    </>
  );
}
