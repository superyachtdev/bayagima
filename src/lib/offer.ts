import "server-only";
import { getDb, type Db } from "@/db";
import { VILLA } from "./availability";
import { nameOf, releaseOldHolds, type Services } from "./bookings";
import { readRoomType, type RoomType } from "./rate-store";
import type { Rates } from "./rates";
import { getStripe, inTestMode } from "./stripe";

/** What a guest needs to book the villa here. */
export type Offer = { rates: Rates; terms: string; testMode: boolean };

/** What still has to happen before guests can book here. Empty when they can. */
export function whatIsMissing(room: RoomType): string[] {
  return [
    !getStripe() && "Add Stripe’s two keys in Cloudflare.",
    !process.env.AIRBNB_ICAL_URL && "Add the Airbnb calendar link in Cloudflare.",
    !room.terms && "Write the cancellation terms.",
    !room.bookable && "Turn on “Take bookings on the website”.",
  ].filter((step) => step !== false);
}

export function getServices(db: Db = getDb()): Services | null {
  const stripe = getStripe();
  return stripe && { db, stripe, airbnbUrl: process.env.AIRBNB_ICAL_URL };
}

/** Null while direct booking is off or anything it needs is missing. Guests then book on Airbnb. */
export async function getVillaOffer(): Promise<Offer | null> {
  try {
    const services = getServices();
    if (!services) return null;
    const { room, rates } = await readRoomType(services.db, VILLA);
    if (whatIsMissing(room).length > 0) return null;
    await releaseOldHolds(services);
    return { rates, terms: room.terms, testMode: inTestMode() };
  } catch (error) {
    console.error("Direct booking is unavailable:", nameOf(error));
    return null;
  }
}
