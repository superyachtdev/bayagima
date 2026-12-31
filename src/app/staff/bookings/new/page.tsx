import type { Metadata } from "next";
import { z } from "zod";
import { newBooking } from "../../hotel-actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { describeStay } from "@/lib/bookings";
import { addDays, nightsBetween, todayInSriLanka } from "@/lib/dates";
import { ENTER_LATE } from "@/lib/front-desk";
import { readGuest } from "@/lib/guests";
import { freeUnitsByType, HOTEL, readHotel } from "@/lib/hotel";
import { readSettings } from "@/lib/hotel-settings";
import { getStripe } from "@/lib/stripe";
import { readPlans, readRoomTypes } from "@/lib/rate-store";
import { money, quote } from "@/lib/rates";
import { readPartners } from "@/lib/partners";
import { CameFrom } from "@/components/staff/came-from";
import { emailSettings } from "@/lib/email";
import { both } from "@/lib/rupees";

export const metadata: Metadata = { title: "New booking" };

const one = z.string().max(80).optional().catch(undefined);

/** First the dates, which stay in the address, then a free room and the guest. */
export default async function NewBookingPage({ searchParams }: PageProps<"/staff/bookings/new">) {
  const who = await requireStaff("book");
  const db = getDb();
  const today = todayInSriLanka();
  const earliest = addDays(today, -ENTER_LATE);
  const query = await searchParams;
  const day = z.iso.date().optional().catch(undefined);
  const arrive = day.parse(query.arrive);
  const leave = day.parse(query.leave);
  const wanted = one.parse(query.room);
  const guestId = one.parse(query.guest);
  const guest = guestId ? (await readGuest(db, guestId))?.guest : undefined;
  const nights = arrive && leave ? nightsBetween(arrive, leave) : -1;
  const ready =
    arrive && leave && arrive >= earliest && leave >= today && nights >= 0 && nights <= 90;

  return (
    <>
      <Bar who={who} here="/staff/bookings" />
      <main>
        <Head
          title="New hotel booking"
          about={
            guest
              ? `For ${guest.name}, who has a profile.`
              : "First the dates, then the room and the guest."
          }
        />
        <form className="card row" action="/staff/bookings/new">
          {wanted && <input type="hidden" name="room" value={wanted} />}
          {guest && <input type="hidden" name="guest" value={guest.id} />}
          <div className="row">
            <label>
              Arrives
              <input name="arrive" type="date" min={earliest} required defaultValue={arrive} />
            </label>
            <label>
              Leaves
              <input
                name="leave"
                type="date"
                min={today}
                required
                defaultValue={leave ?? (arrive && addDays(arrive, 1))}
              />
            </label>
            <button className={ready ? "plain" : undefined}>Show free rooms</button>
          </div>
        </form>
        {arrive && leave && !ready && (
          <p className="bad">
            Please choose dates from today on, with at most 90 nights. A guest who is already here
            can have arrived up to {ENTER_LATE} days ago.
          </p>
        )}
        {ready && nights === 0 && (
          <p>
            They leave on the day they arrive. It costs one night, and the room stays taken until
            the next morning.
          </p>
        )}
        {ready && arrive < today && (
          <p>This guest arrived earlier. Add the booking, then check them in as usual.</p>
        )}
        {ready && (
          <Details
            key={`${arrive}${leave}`}
            arrive={arrive}
            leave={leave}
            wanted={wanted}
            guest={guest}
            mayAgree={who.can.includes("agree-price")}
          />
        )}
      </main>
    </>
  );
}

type DetailsProps = {
  arrive: string;
  leave: string;
  wanted?: string;
  guest?: { id: string; name: string; email: string | null; phone: string };
  mayAgree: boolean;
};

async function Details({ arrive, leave, wanted, guest, mayAgree }: DetailsProps) {
  const sameDay = arrive === leave;
  const until = sameDay ? addDays(arrive, 1) : leave;
  const db = getDb();
  const [{ types }, rates, { rupees }, plans, partners] = await Promise.all([
    readHotel(db),
    readRoomTypes(db, HOTEL),
    readSettings(db),
    readPlans(db),
    readPartners(db),
  ]);
  const extraGuests = rates.some((r) => r.rates.extraGuests);
  const free = await freeUnitsByType(
    db,
    types.map((type) => type.id),
    arrive,
    until,
  );
  const choices = types.flatMap((type) => {
    const units = free.get(type.id) ?? [];
    const found = rates.find((r) => r.room.id === type.id);
    if (units.length === 0 || !found) return [];
    const price = quote(found.rates, arrive, until);
    return [{ type, units, price: both(price.totalCents, type.currency, rupees) }];
  });
  if (choices.length === 0) return <p className="bad">No room is free for all of those nights.</p>;

  const values = choices.flatMap((c) => c.units.map((unit) => `${c.type.id}:${unit}`));
  const taken = wanted && !values.includes(wanted);
  return (
    <section className="card">
      <h2>{describeStay({ startsOn: arrive, endsOn: until, sameDay })}</h2>
      {taken && <p className="bad">The room you clicked is not free for all of those nights.</p>}
      <ResultForm action={newBooking}>
        <input type="hidden" name="arrive" value={arrive} />
        <input type="hidden" name="leave" value={leave} />
        {guest && <input type="hidden" name="guest" value={guest.id} />}
        <div className="row">
          <label>
            Room and normal price
            <select name="room" defaultValue={wanted && !taken ? wanted : undefined}>
              {choices.map(({ type, units, price }) => (
                <optgroup
                  key={type.id}
                  label={`${type.name}, ${price}, up to ${type.maxGuests} guests`}
                >
                  <option value={`${type.id}:`}>
                    Any {type.name}, {price}
                  </option>
                  {type.rooms
                    .filter((room) => units.includes(room.unit))
                    .map((room) => (
                      <option key={room.id} value={`${type.id}:${room.unit}`}>
                        {room.name}, {price}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label>
            Adults
            <input name="adults" type="number" min={1} max={12} required defaultValue={2} />
          </label>
          <label>
            Children
            <input name="children" type="number" min={0} max={12} required defaultValue={0} />
          </label>
        </div>
        {extraGuests && (
          <p>Guests above the number that a price covers are added to it when you save.</p>
        )}
        {plans.length > 0 && (
          <div className="row">
            <label>
              Rate
              <select name="plan" defaultValue="">
                <option value="">Standard</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {[
                      p.name,
                      p.percentOff > 0 && `${p.percentOff}% off`,
                      p.guestCents > 0 && `${money(p.guestCents, "usd")} more per guest and night`,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <div className="row">
          <label>
            Full name
            <input name="name" required minLength={2} maxLength={120} defaultValue={guest?.name} />
          </label>
          <label>
            Email, to recognise them next time
            <input name="email" type="email" maxLength={254} defaultValue={guest?.email ?? ""} />
          </label>
          <label>
            Phone
            <input name="phone" type="tel" maxLength={40} defaultValue={guest?.phone} />
          </label>
        </div>
        <CameFrom partners={partners} />
        <label>
          Note
          <textarea name="note" rows={2} maxLength={1000} />
        </label>
        <div className="row">
          <label>
            Payment
            <select name="pay" defaultValue="later">
              <option value="later">Book now, take the money later</option>
              <option value="link" disabled={sameDay || !getStripe()}>
                Send a payment link, keep the room for a day
              </option>
            </select>
          </label>
          {mayAgree && (
            <label>
              Agreed total, if it is not the normal price
              <input name="agreed" inputMode="decimal" />
            </label>
          )}
        </div>
        {emailSettings() && (
          <label className="tick">
            <input type="checkbox" name="confirm" defaultChecked />
            Email the guest a confirmation, if there is an email address
          </label>
        )}
        <button>Add the booking</button>
      </ResultForm>
    </section>
  );
}
