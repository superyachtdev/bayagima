import type { Metadata } from "next";
import { markRate, saveRates, saveTerms } from "../actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { RateCalendar } from "@/components/staff/rate-calendar";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { VILLA } from "@/lib/availability";
import { todayInSriLanka } from "@/lib/dates";
import { readRoomType } from "@/lib/rate-store";

export const metadata: Metadata = { title: "Rates" };

const plain = (cents: number) => (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);

export default async function RatesPage() {
  const who = await requireStaff("manager");
  const { room, rates } = await readRoomType(getDb(), VILLA);
  const currency = room.currency.toUpperCase();

  return (
    <>
      <Bar who={who} here="/staff/rates" />
      <main>
        <h1>{room.name}: rates</h1>
        <p>
          Changes show on the website straight away. Bookings already made keep their price. Prices
          on Airbnb are separate, so change those there.
        </p>

        <h2>Prices</h2>
        <ResultForm action={saveRates} className="row">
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
          <button>Save prices</button>
        </ResultForm>

        <h2>Peak and off-peak dates</h2>
        <p>
          Every night is off-peak until you mark it. Click the first and the last night, then press a
          button.
        </p>
        <ResultForm action={markRate}>
          <RateCalendar today={todayInSriLanka()} rates={rates} />
        </ResultForm>

        <h2>Booking on the website</h2>
        <ResultForm action={saveTerms}>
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
