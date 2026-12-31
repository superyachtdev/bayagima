import { linkHostTools, unlinkHostTools } from "@/app/staff/actions";
import { ResultForm } from "./result-form";
import type { calendarFeeds } from "@/db/schema";
import {
  hasHostToken,
  HostToolsError,
  readHostListings,
  type HostListing,
  type HostSettings,
} from "@/lib/host-tools";
import { place } from "@/lib/place";

type Feed = typeof calendarFeeds.$inferSelect;

export const when = (time: Date) =>
  time.toLocaleString("en-GB", {
    timeZone: place().timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  });

type Props = { settings: HostSettings; read?: Feed; sent?: Feed; isOwner: boolean };

/** The fast link to Airbnb. Everyone sees how it is doing, and only the owner can switch it. */
export async function HostTools({ settings, read, sent, isOwner }: Props) {
  return (
    <section className="card">
      <h2>Fast link to Airbnb</h2>
      {settings.on ? (
        <>
          <p>
            On, through Host Tools. Taken nights go to Airbnb as soon as they change here, and
            nothing else does. Prices on Airbnb are separate. Block nights here, never on Airbnb, because the link opens them
            there again.
          </p>
          {sent?.lastSuccessAt && <p>Last sent or checked {when(sent.lastSuccessAt)}, Sri Lanka time.</p>}
          {sent?.lastError && <p className="bad">Sending failed: {sent.lastError}</p>}
          {read?.lastSuccessAt && <p>Bookings last read {when(read.lastSuccessAt)}.</p>}
          {read?.lastError && <p className="bad">Reading failed: {read.lastError}</p>}
          {isOwner && (
            <ResultForm action={unlinkHostTools}>
              <p>After turning it off, add our calendar link on Airbnb again. This page then shows it.</p>
              <button className="plain">Turn off</button>
            </ResultForm>
          )}
        </>
      ) : (
        <TurnOn />
      )}
    </section>
  );
}

async function TurnOn() {
  if (!hasHostToken()) {
    return (
      <p>
        Off. To set it up, copy the Auth Token from Host Tools (Settings, API &amp; Integrations) and
        add it in Cloudflare as a secret named <code>HOSTTOOLS_TOKEN</code>. Then come back here.
      </p>
    );
  }
  let listings: HostListing[];
  try {
    listings = await readHostListings();
  } catch (error) {
    return (
      <p className="bad">
        {error instanceof HostToolsError ? error.message : "Host Tools didn’t answer. Open this page again in a minute."}
      </p>
    );
  }
  if (listings.length === 0) {
    return <p>Off. Connect Airbnb in Host Tools first. The villa then shows up here.</p>;
  }
  return (
    <>
      <p>
        Off. Turning it on sends our taken nights to Airbnb within seconds, through Host Tools. It sends
        no prices. It replaces
        the calendar link on Airbnb, and Airbnb turns on Instant Book, which you can turn off there
        again. Airbnb’s Smart Pricing stops, if you use it. Nights that are closed only on Airbnb move to “Blocked by us”, where you can unblock them.
      </p>
      <ResultForm action={linkHostTools}>
        <label>
          Listing
          <select name="listing" required defaultValue={listings.length === 1 ? listings[0]._id : ""}>
            <option value="" disabled>
              Choose the villa
            </option>
            {listings.map((l) => (
              <option key={l._id} value={l._id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <label className="tick">
          <input type="checkbox" name="ready" required />I have saved a copy of Airbnb’s prices
        </label>
        <button>Turn on</button>
      </ResultForm>
    </>
  );
}
