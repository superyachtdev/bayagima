import type { Metadata } from "next";
import { saveSite, saveSites } from "./actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { RateTabs } from "@/components/staff/rate-tabs";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { channex, readSitesState, sitePrice } from "@/lib/channels";
import { formatTime, todayInSriLanka } from "@/lib/dates";
import { HOTEL } from "@/lib/hotel";
import { readSettings, type HotelSettings } from "@/lib/hotel-settings";
import { readPartner, type Partner } from "@/lib/partners";
import { readRoomTypes } from "@/lib/rate-store";
import { money } from "@/lib/rates";
import { isFirst } from "@/lib/place";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Booking sites" };

/** Selling the hotel's rooms on other sites, each with its own price. */
export default async function SitesPage() {
  const who = await requireStaff("hotel-rates");
  if (!isFirst()) redirect("/staff/today");
  const db = getDb();
  const [types, settings, state] = await Promise.all([
    readRoomTypes(db, HOTEL),
    readSettings(db),
    readSitesState(db),
  ]);
  const { sites } = settings;
  const list = await Promise.all(
    sites.each.map(async (site) => ({ site, partner: await readPartner(db, site.partnerId) })),
  );
  const rooms = types.map((t) => t.room);
  const today = todayInSriLanka();
  return (
    <>
      <Bar who={who} here="/staff/rates?room=hotel" />
      <main>
        <Head
          title="Booking sites"
          about="Sells the hotel’s rooms on sites such as Booking.com, through a company called Channex. The villa is never on them."
        />
        <RateTabs types={rooms} here="sites" />
        {sites.on && state.error && <p className="bad">The sites are not up to date: {state.error}</p>}
        {sites.on && !state.error && state.okAt > 0 && (
          <p className="good">Up to date since {formatTime(new Date(state.okAt))}. We look every five minutes.</p>
        )}
        <section className="card">
          <h2>Sites</h2>
          {list.length === 0 && <p>None yet. Google’s hotel search counts as a site too.</p>}
          {list.map(({ site, partner }) => (
            <details key={site.partnerId} className="fold">
              <summary>
                {partner?.name}, {site.onTop > 0 ? `${site.onTop}% more than here` : "same price as here"}
                {types[0] &&
                  `, tonight ${money(sitePrice(types[0].rates, today, site.onTop), types[0].room.currency)}`}
              </summary>
              <SiteForm site={site} partner={partner} rooms={rooms} />
            </details>
          ))}
          <details className="fold" open={list.length === 0}>
            <summary>Add a site</summary>
            <SiteForm rooms={rooms} key={list.length} />
          </details>
        </section>
        <section className="card">
          <h2>Connection</h2>
          {!channex() && (
            <p>
              Channex sells to software makers, so ask them first if they take one hotel with its own
              system. The steps are in the README, under “Booking sites”.
            </p>
          )}
          <ResultForm action={saveSites}>
            <label className="tick">
              <input type="checkbox" name="on" defaultChecked={sites.on} />
              Send free rooms and prices to the sites, and take in their bookings
            </label>
            <label className="tick">
              <input type="checkbox" name="compare" defaultChecked={sites.compare} />
              Show guests on our website when a site is dearer. Check your contract with the site first:
              some don’t allow lower prices elsewhere
            </label>
            <div className="row">
              <label>
                Id of the hotel at Channex
                <input name="property" maxLength={60} defaultValue={sites.property} autoComplete="off" />
              </label>
              {rooms.map((room) => (
                <label key={room.id}>
                  Room id of {room.name}
                  <input
                    name={`room-${room.id}`}
                    maxLength={60}
                    defaultValue={sites.rooms[room.id]}
                    autoComplete="off"
                  />
                </label>
              ))}
            </div>
            <button>Save</button>
          </ResultForm>
        </section>
      </main>
    </>
  );
}

type SiteFormProps = {
  site?: HotelSettings["sites"]["each"][number];
  partner?: Partner | null;
  rooms: { id: string; name: string }[];
};

function SiteForm({ site, partner, rooms }: SiteFormProps) {
  return (
    <ResultForm action={saveSite}>
      {site && <input type="hidden" name="id" value={site.partnerId} />}
      <div className="row">
        <label>
          Name, as Channex writes it
          <input name="name" required minLength={2} maxLength={60} placeholder="Booking.com" defaultValue={partner?.name} />
        </label>
        <label>
          What they keep, %
          <input name="commissionPercent" type="number" min={0} max={60} required defaultValue={partner?.commissionPercent ?? 15} />
        </label>
        <label>
          How much more it costs there, %
          <input name="onTop" type="number" min={0} max={100} step="0.5" required defaultValue={site?.onTop ?? 0} />
        </label>
        {rooms.map((room) => (
          <label key={room.id}>
            Rate id of {room.name}
            <input name={`plan-${room.id}`} maxLength={60} defaultValue={site?.plans[room.id]} autoComplete="off" />
          </label>
        ))}
      </div>
      <div className="turns">
        <button>{site ? "Save" : "Add"}</button>
        {site && (
          <button name="do" value="remove" className="plain">
            Remove
          </button>
        )}
      </div>
    </ResultForm>
  );
}
