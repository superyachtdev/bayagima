import type { Metadata } from "next";
import Link from "next/link";
import { editRoom, newRoom, saveOpening, saveType } from "../hotel-actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { readHotel, type Hotel } from "@/lib/hotel";
import { whatHotelIsMissing } from "@/lib/offer";
import { money } from "@/lib/rates";
import { inTestMode } from "@/lib/stripe";
import { isFirst } from "@/lib/place";

export const metadata: Metadata = { title: "Rooms" };

export default async function RoomsPage() {
  const who = await requireStaff("rooms");
  const hotel = await readHotel(getDb());
  const missing = whatHotelIsMissing(hotel);
  const count = hotel.types.reduce((sum, type) => sum + type.rooms.length, 0);

  return (
    <>
      <Bar who={who} here="/staff/rooms" />
      <main>
        <Head title="Rooms" about={`${count} rooms of ${hotel.types.length} types`} />
        {!isFirst() ? null : missing.length > 0 ? (
          <div className="bad">
            <p>Guests can’t book the hotel on the website yet. Still to do:</p>
            <ul>
              {missing.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="good">
            Guests can book the hotel on the website.
            {inTestMode() && " Stripe is in test mode, so no real money moves."}
          </p>
        )}

        {isFirst() && (
          <section className="card">
            <h2>Opening date</h2>
            <ResultForm action={saveOpening} className="row">
              <label>
                The first night guests can book on the website
                <input name="opensOn" type="date" defaultValue={hotel.opensOn ?? ""} />
              </label>
              <button>Save</button>
            </ResultForm>
          </section>
        )}

        {hotel.types.map((type) => (
          <article key={type.id}>
            <h3>{type.name}</h3>
            <p>
              {money(type.offPeakCents, type.currency)} off-peak,{" "}
              {money(type.peakCents, type.currency)} peak.{" "}
              <Link href={`/staff/rates?room=${type.id}`}>Change the rates</Link>
            </p>
            <details className="fold">
              <summary>Change the name, beds and description</summary>
              <TypeForm type={type} />
            </details>
            <details className="fold">
              <summary>
                {type.rooms.length} {type.rooms.length === 1 ? "room" : "rooms"}
                {type.rooms.length > 0 && `: ${type.rooms.map((room) => room.name).join(", ")}`}
              </summary>
              {type.rooms.map((room) => (
                <ResultForm key={room.id} action={editRoom} className="row">
                  <input type="hidden" name="id" value={room.id} />
                  <label>
                    Name or number
                    <input name="name" required maxLength={60} defaultValue={room.name} />
                  </label>
                  <div className="turns">
                    <button className="plain">Rename</button>
                    <button className="plain" name="do" value="remove">
                      Stop using
                    </button>
                  </div>
                </ResultForm>
              ))}
              <ResultForm action={newRoom} className="row">
                <input type="hidden" name="type" value={type.id} />
                <label>
                  New room
                  <input name="name" required maxLength={60} />
                </label>
                <button>Add</button>
              </ResultForm>
            </details>
          </article>
        ))}

        <section className="card">
          <h2>New room type</h2>
          <TypeForm />
        </section>
      </main>
    </>
  );
}

function TypeForm({ type }: { type?: Hotel["types"][number] }) {
  return (
    <ResultForm action={saveType}>
      <input type="hidden" name="id" value={type?.id ?? ""} />
      <div className="row">
        <label>
          Name
          <input name="name" required minLength={2} maxLength={80} defaultValue={type?.name} />
        </label>
        <label>
          Beds
          <input name="beds" maxLength={120} defaultValue={type?.beds} />
        </label>
        <label>
          Most guests
          <input
            name="maxGuests"
            type="number"
            min={1}
            max={12}
            required
            defaultValue={type?.maxGuests ?? 2}
          />
        </label>
      </div>
      <label>
        Description, shown to guests
        <textarea name="about" rows={2} maxLength={600} defaultValue={type?.about} />
      </label>
      <button>{type ? "Save" : "Add type"}</button>
    </ResultForm>
  );
}
