import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { editGuest } from "../../hotel-actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { describePrice, describeStay } from "@/lib/bookings";
import { readGuest } from "@/lib/guests";

export const metadata: Metadata = { title: "Guest" };

export default async function GuestPage({ params }: PageProps<"/staff/guests/[id]">) {
  const who = await requireStaff();
  const found = await readGuest(getDb(), (await params).id);
  if (!found) notFound();
  const { guest: g, stays } = found;

  return (
    <>
      <Bar who={who} here="/staff/guests" />
      <main>
        <h1>{g.name}</h1>
        {g.allergies && <p className="bad">Allergies: {g.allergies}</p>}
        <p>
          <Link href={`/staff/bookings/new?guest=${g.id}`}>New booking for this guest</Link>
        </p>

        <h2>Stays</h2>
        <ul className="list">
          {stays.map(({ booking: b, room }) => (
            <li key={b.id}>
              <span>
                <Link href={`/staff/bookings/${b.id}`}>{describeStay(b)}</Link>
                <br />
                {room}
              </span>
              <span>{b.status === "cancelled" ? "Cancelled" : describePrice(b)}</span>
            </li>
          ))}
        </ul>

        <h2>Profile</h2>
        <ResultForm action={editGuest}>
          <input type="hidden" name="id" value={g.id} />
          <div className="row">
            <label>
              Full name
              <input name="name" required minLength={2} maxLength={120} defaultValue={g.name} />
            </label>
            <label>
              Email
              <input name="email" type="email" maxLength={254} defaultValue={g.email ?? ""} />
            </label>
            <label>
              Phone
              <input name="phone" type="tel" maxLength={40} defaultValue={g.phone} />
            </label>
            <label>
              Country
              <input name="country" maxLength={80} defaultValue={g.country} />
            </label>
          </div>
          <label>
            Allergies. Staff see these on the Today page
            <input name="allergies" maxLength={500} defaultValue={g.allergies} />
          </label>
          <label>
            Likes, such as a quiet room or an early breakfast
            <textarea name="preferences" rows={2} maxLength={1000} defaultValue={g.preferences} />
          </label>
          <label>
            Notes
            <textarea name="notes" rows={3} maxLength={2000} defaultValue={g.notes} />
          </label>
          <button>Save</button>
        </ResultForm>
      </main>
    </>
  );
}
