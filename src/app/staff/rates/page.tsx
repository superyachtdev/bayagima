import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { markRate, saveRates, saveSeason, saveTerms } from "../actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { MonthDay } from "@/components/staff/month-day";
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
          <label>
              Longer stays: nights needed
              <input name="longStayNights" type="number" min={0} max={90} required defaultValue={room.longStayNights} />
            </label>
          <label>
              Longer stays: % off every night (0 for none)
              <input name="longStayPercent" type="number" min={0} max={90} required defaultValue={room.longStayPercent} />
            </label>
          {isVilla && (
            <>
              <label>
              Last minute: booked up to this many days before arrival
              <input name="lastMinuteDays" type="number" min={0} max={30} required defaultValue={room.lastMinuteDays} />
            </label>
              <label>
              Last minute: % off every night (0 for none)
              <input name="lastMinutePercent" type="number" min={0} max={90} required defaultValue={room.lastMinutePercent} />
            </label>
            </>
          )}
          {isVilla && (
            <label>
              Staff service fee, % of the nights
              <input
                name="service"
                type="number"
                min={0}
                max={30}
                required
                defaultValue={rates.servicePercent}
              />
            </label>
          )}
          <button>Save prices</button>
        </ResultForm>
        {isVilla && (
          <p>
            A stay that qualifies for both discounts gets the larger one, not both. The service fee
            is worked out after the discount.
            {room.noticeDays > 0 &&
              ` Guests must now book at least ${room.noticeDays} ${room.noticeDays === 1 ? "day" : "days"} ahead, so set that to 0 if they may book on the day they arrive.`}
          </p>
        )}
        {!isVilla && (
          <p>
            Guests pay a {rates.servicePercent}% service charge on top of these prices, as its own
            line. Change it under <Link href="/staff/settings">Settings</Link>.
          </p>
        )}

        <h2>Off-peak season</h2>
        <p>
          The same every year, and the rest of the year is peak.
          {!isVilla && " It counts for every hotel room type."}
        </p>
        <ResultForm key={`season-${room.id}`} action={saveSeason} className="row">
          {thisRoom}
          <MonthDay name="from" label="First night" value={rates.offPeak.from} />
          <MonthDay name="until" label="Last night" value={rates.offPeak.until} />
          <button>Save season</button>
        </ResultForm>

        <h2>Dates that are different</h2>
        <p>
          What you mark here comes before the season. Click the first and the last night, then press
          a button. “Usual season” takes a mark off again.
        </p>
        <ResultForm key={`dates-${room.id}`} action={markRate}>
          {thisRoom}
          {!isVilla && (
            <label className="tick">
              <input type="checkbox" name="all" defaultChecked />
              Do this for every hotel room type together, apart from an own price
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
