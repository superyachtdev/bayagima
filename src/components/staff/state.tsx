import type { Booking } from "@/lib/bookings";
import type { Room } from "@/lib/hotel";

const NAMES = {
  held: "Waiting for payment",
  confirmed: "Booked",
  in: "Checked in",
  out: "Checked out",
  closed: "Closed",
  expired: "Never paid",
  clashed: "Not possible, not charged",
  cancelled: "Cancelled",
  "no-show": "Did not come",
  "walk-in": "Outside guest",
  "on-hold": "On hold",
  released: "Hold ended",
};
export type Look = keyof typeof NAMES;

/** Where a booking stands, in one word. The calendar and the lists use the same colours for it. */
export const lookOf = (b: Pick<Booking, "status" | "arrivedAt" | "leftAt" | "noShowAt">): Look =>
  b.noShowAt ? "no-show" : b.leftAt ? "out" : b.arrivedAt ? "in" : b.status;

export function State({ of }: { of: Pick<Booking, "status" | "arrivedAt" | "leftAt" | "noShowAt"> }) {
  return <LookTag look={lookOf(of)} />;
}

export const LookTag = ({ look }: { look: Look }) => (
  <span className={`tag tag--${look}`}>{NAMES[look]}</span>
);

const CLEANING = { dirty: "To clean", clean: "Clean", checked: "Ready" };

export function Cleaning({ state }: { state: Room["cleaning"] }) {
  return <span className={`tag tag--${state}`}>{CLEANING[state]}</span>;
}
