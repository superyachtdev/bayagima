import type { Metadata } from "next";
import { newProperty, removeProperty, renameProperty } from "./actions";
import { currentStaff, requireDirector } from "../session";
import { Bar } from "@/components/staff/bar";
import { CountryFields } from "@/components/staff/country-fields";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { findCountry, townOf } from "@/content/countries";
import { getMainDb } from "@/db";
import { FIRST, place } from "@/lib/place";
import { readPlaces, readSpares } from "@/lib/properties";

export const metadata: Metadata = { title: "Properties" };

/** Every property, and the form that adds one. For directors and the owner. */
export default async function PropertiesPage({ searchParams }: PageProps<"/staff/properties">) {
  const director = await requireDirector();
  const { added, taken } = await searchParams;
  const all = await readPlaces(getMainDb());
  const isNew = all.find((p) => p.slot === added);
  const here = place().slot;
  const isFull = all.length > readSpares().size;

  return (
    <>
      <Bar who={(await currentStaff()) ?? director} here="/staff/properties" />
      <main>
        <Head
          title="Properties"
          about="Each property has its own rooms, bookings, guests, orders, stock and staff. None of it is shared."
        />
        {taken && (
          <p className="warn" role="alert">
            Someone at that property has the same username as you. Give one of you another username
            under Logins, then try again.
          </p>
        )}
        {isNew && (
          <section className="card" role="status">
            <h2>{isNew.name} is ready</h2>
            <p>
              It is empty. Start with Rooms, then Rates, Settings and Logins. The groups are the same
              as at {FIRST.name}.
            </p>
            <form action="/staff/properties/open" method="post">
              <button name="slot" value={isNew.slot}>
                Open {isNew.name}
              </button>
            </form>
          </section>
        )}
        <div className="cols">
          <section className="card">
            <h2>Your properties</h2>
            <ul className="list">
              {all.map((p) => (
                <li key={p.slot}>
                  <span>
                    <b>{p.name}</b>
                    <br />
                    {p.town}, {findCountry(p.country)?.name}. {p.currency}, {townOf(p.timeZone)} time
                  </span>
                  <div className="turns">
                    {p.slot === here ? (
                      <span>You are here</span>
                    ) : (
                      <form action="/staff/properties/open" method="post">
                        <button name="slot" value={p.slot} className="plain">
                          Open
                        </button>
                      </form>
                    )}
                    {p.slot !== FIRST.slot && (
                      <details>
                        <summary>Change</summary>
                        <ResultForm action={renameProperty}>
                          <input type="hidden" name="slot" value={p.slot} />
                          <Names name={p.name} town={p.town} />
                          <button>Save</button>
                        </ResultForm>
                        {p.slot !== here && (
                          <ResultForm action={removeProperty}>
                            <input type="hidden" name="slot" value={p.slot} />
                            <p>
                              Added by mistake? You can remove it until it has a booking or a guest.
                              Its rooms, menu and staff go too.
                            </p>
                            <button className="plain">Remove this property</button>
                          </ResultForm>
                        )}
                      </details>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
          <section className="card" id="add">
            <h2>Add property</h2>
            {isFull ? (
              <p>There is no room for another property yet. It takes a small change to the system first.</p>
            ) : (
              <>
                <p>You get the same staff system with nothing in it yet.</p>
                <ResultForm action={newProperty}>
                  <Names />
                  <CountryFields />
                  <button>Add property</button>
                </ResultForm>
              </>
            )}
          </section>
        </div>
      </main>
    </>
  );
}

const Names = ({ name, town }: { name?: string; town?: string }) => (
  <>
    <label>
      Name
      <input name="name" required minLength={2} maxLength={60} defaultValue={name} />
    </label>
    <label>
      Town
      <input name="town" required minLength={2} maxLength={60} defaultValue={town} />
    </label>
  </>
);
