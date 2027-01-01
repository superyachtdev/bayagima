import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { markRate, saveRates, saveSeason, saveTerms } from "../actions";
import { requireStaff } from "../session";
import { saveExtraGuests } from "./options/actions";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { MaybeLink } from "@/components/staff/maybe-link";
import { MonthDay } from "@/components/staff/month-day";
import { RateCalendar } from "@/components/staff/rate-calendar";
import { RateTabs } from "@/components/staff/rate-tabs";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { VILLA } from "@/lib/availability";
import { describeStay } from "@/lib/bookings";
import { todayInSriLanka } from "@/lib/dates";
import { HOTEL } from "@/lib/hotel";
import { readRoomType, readRoomTypes } from "@/lib/rate-store";
import { isFirst } from "@/lib/place";

export const metadata: Metadata = { title: "Rates" };

const plain = (cents: number) => (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);

const ordinal = (n: number) => (n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

/** The villa's rates, or one hotel room type's with `?room=`. `?room=hotel` is the first of them. */
export default async function RatesPage({ searchParams }: PageProps<"/staff/rates">) {
  const who = await requireStaff("hotel-rates", "villa-rates");
  const wanted = (await searchParams).room;
  const hotel = wanted ? await readRoomTypes(getDb(), HOTEL) : [];
  const found = wanted
    ? wanted === HOTEL
      ? hotel[0]
      : hotel.find((type) => type.room.id === wanted)
    : await readRoomType(getDb(), VILLA);
  // A property that was just added has no room types yet.
  if (wanted === HOTEL && !found) redirect("/staff/rooms");
  if (!found) notFound();
  if (!who.can.includes(found.room.id === VILLA ? "villa-rates" : "hotel-rates")) {
    redirect(found.room.id === VILLA ? "/staff/rates?room=hotel" : "/staff/rates");
  }
  const { room, rates } = found;
  const isVilla = room.id === VILLA;
  const thisRoom = <input type="hidden" name="room" value={room.id} />;
  const currency = room.currency.toUpperCase();
  // Until someone ticks the box below, the villa's guests still pay the fee it was set up with.
  const oldFee = isVilla ? rates.servicePercent : 0;
  const ownPrices = rates.periods.filter((p) => p.rate === "own" && p.end > todayInSriLanka());

  return (
    <>
      <Bar who={who} here={isVilla ? "/staff/rates" : "/staff/rates?room=hotel"} />
      <main>
        <Head
          title={isVilla ? "Villa rates" : `Rates: ${room.name}`}
          about={`${isFirst() ? "Changes show on the website straight away. " : ""}Bookings already made keep their price.${isVilla ? " Prices on Airbnb are separate, so change those there." : ""}`}
        />
        {!isVilla && (
          <RateTabs types={hotel.map((type) => type.room)} here={room.id} />
        )}

        <section className="card">
          <h2>Prices</h2>
          {isVilla && (
            <p>
              <strong>Include the staff’s 10% in these prices.</strong> We have agreed to pay it to
              them, and guests only see one price per night.
            </p>
          )}
          <ResultForm key={`prices-${room.id}`} action={saveRates} className="row">
            {thisRoom}
            <label>
              Off-peak, per night ({currency})
              <input
                name="offPeak"
                inputMode="decimal"
                required
                defaultValue={plain(room.offPeakCents)}
              />
            </label>
            <label>
              Peak, per night ({currency})
              <input
                name="peak"
                inputMode="decimal"
                required
                defaultValue={plain(room.peakCents)}
              />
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
              <input
                name="minNights"
                type="number"
                min={1}
                max={60}
                required
                defaultValue={room.minNights}
              />
            </label>
            <label>
              Book at least this many days ahead
              <input
                name="noticeDays"
                type="number"
                min={0}
                max={365}
                required
                defaultValue={room.noticeDays}
              />
            </label>
            <label>
              Longer stays: nights needed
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
              Longer stays: % off every night (0 for none)
              <input
                name="longStayPercent"
                type="number"
                min={0}
                max={90}
                required
                defaultValue={room.longStayPercent}
              />
            </label>
            {isVilla && (
              <>
                <label>
                  Last minute: booked up to this many days before arrival
                  <input
                    name="lastMinuteDays"
                    type="number"
                    min={0}
                    max={30}
                    required
                    defaultValue={room.lastMinuteDays}
                  />
                </label>
                <label>
                  Last minute: % off every night (0 for none)
                  <input
                    name="lastMinutePercent"
                    type="number"
                    min={0}
                    max={90}
                    required
                    defaultValue={room.lastMinutePercent}
                  />
                </label>
              </>
            )}
            {oldFee > 0 && (
              <label className="tick">
                <input type="checkbox" name="feeIncluded" />
                These prices now include the staff’s 10%, so stop adding {oldFee}% at checkout
              </label>
            )}
            <button>Save prices</button>
          </ResultForm>
          {oldFee > 0 && (
            <p className="warn">
              Guests still pay a {oldFee}% staff service fee on top, as its own line. To end that,
              enter prices with the 10% in them, tick the box and save.
              {ownPrices.length > 0 &&
                ` Nights with their own price need the 10% too: ${ownPrices
                  .map((p) => describeStay({ startsOn: p.start, endsOn: p.end }))
                  .join("; ")}. Change those right after you save.`}
            </p>
          )}
          {isVilla && (
            <p>
              A stay that qualifies for both discounts gets the larger one, not both.
              {room.noticeDays > 0 &&
                ` Guests must now book at least ${room.noticeDays} ${room.noticeDays === 1 ? "day" : "days"} ahead, so set that to 0 if they may book on the day they arrive.`}
            </p>
          )}
          {!isVilla && (
            <p>
              Guests pay a {rates.servicePercent}% service charge on top of these prices, as its own
              line. Change it under{" "}
              <MaybeLink href={who.can.includes("settings") && "/staff/settings"}>
                Settings
              </MaybeLink>
              .
            </p>
          )}
          {!isVilla && (
            <details className="fold">
              <summary>
                Extra guests
                {room.includedGuests > 0 && `, from the ${ordinal(room.includedGuests + 1)} on`}
              </summary>
              <ResultForm key={`guests-${room.id}`} action={saveExtraGuests} className="row">
                {thisRoom}
                <label>
                  The price covers this many guests. 0 is everyone the room sleeps
                  <input
                    name="includedGuests"
                    type="number"
                    min={0}
                    max={12}
                    required
                    defaultValue={room.includedGuests}
                  />
                </label>
                <label>
                  Each adult above that, per night ({currency})
                  <input
                    name="extraAdultCents"
                    inputMode="decimal"
                    required
                    defaultValue={plain(room.extraAdultCents)}
                  />
                </label>
                <label>
                  Each child above that, per night ({currency})
                  <input
                    name="extraChildCents"
                    inputMode="decimal"
                    required
                    defaultValue={plain(room.extraChildCents)}
                  />
                </label>
                <button className="plain">Save</button>
              </ResultForm>
            </details>
          )}
        </section>

        <section className="card">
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
        </section>

        <section className="card">
          <h2>Dates that are different</h2>
          <p>
            What you mark here comes before the season. Click the first and the last night, then
            press a button. “Usual season” takes a mark off again.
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
        </section>

        <section className="card">
          <h2>Booking on the website</h2>
          {!isVilla && <p>This part is the same for every hotel room type.</p>}
          <ResultForm action={saveTerms}>
            {thisRoom}
            <label>
              Cancellation terms. Guests agree to these before they pay
              <textarea name="terms" rows={4} maxLength={2000} defaultValue={room.terms} />
            </label>
            <label>
              Guests can cancel online until this many days before check-in. They get back what they
              paid, less Stripe’s fee, so the terms must say so. Leave it empty for no cancel button
              <input name="cancelDays" type="number" min={1} max={365} defaultValue={room.cancelDays ?? ""} />
            </label>
            <label className="tick">
              <input type="checkbox" name="bookable" defaultChecked={room.bookable} />
              Take bookings on the website
            </label>
            <button>Save</button>
          </ResultForm>
        </section>
      </main>
    </>
  );
}
