import type { Booking } from "@/lib/bookings";
import type { Partner } from "@/lib/partners";
import { SOURCES, TO_CHOOSE } from "@/lib/sources";

type Props = {
  partners: Partner[];
  booking?: Pick<Booking, "cameFrom" | "partnerId" | "source">;
};

/** How a guest reached us, and who sent them. The second list is only there once we have some. */
export function CameFrom({ partners, booking }: Props) {
  // An agent or a company that we no longer work with stays on the bookings it has.
  const gone = booking?.partnerId && !partners.some((p) => p.id === booking.partnerId);
  return (
    <div className="row">
      <label>
        How they reached us
        <select name="cameFrom" defaultValue={booking?.cameFrom ?? ""}>
          <option value="">{booking?.source === "website" ? "The website" : "Not written down"}</option>
          {TO_CHOOSE.map((s) => (
            <option key={s} value={s}>
              {SOURCES[s]}
            </option>
          ))}
          {booking?.cameFrom && !TO_CHOOSE.some((s) => s === booking.cameFrom) && (
            <option value={booking.cameFrom}>
              {SOURCES[booking.cameFrom as keyof typeof SOURCES]}
            </option>
          )}
        </select>
      </label>
      {(partners.length > 0 || gone) && (
        <label>
          Travel agent or company
          <select name="partner" defaultValue={booking?.partnerId ?? ""}>
            <option value="">None</option>
            {gone && <option value={booking.partnerId!}>As before</option>}
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.percentOff > 0 && `, ${p.percentOff}% off`}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
