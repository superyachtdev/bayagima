import "server-only";
import { cache } from "react";
import { getDb, type Db } from "@/db";
import { VILLA } from "./availability";
import { nameOf, releaseOldHolds, type Services } from "./bookings";
import { fullNights, HOTEL, readHotel, type Hotel } from "./hotel";
import { depositRule, readSettings, type HotelSettings } from "./hotel-settings";
import { readOnlineExtras, readPlans, readRoomType, readRoomTypes, type RoomType } from "./rate-store";
import type { Block, Day } from "./dates";
import type { DepositRule, OnlineExtra, Plan, Rates } from "./rates";
import { getStripe, inTestMode, publishableKey } from "./stripe";

/** What a guest needs to book here. */
export type Offer = {
  rates: Rates;
  terms: string;
  /** Guests can cancel online until this many days before check-in. Null without a cancel button. */
  cancelDays: number | null;
  testMode: boolean;
};

const NO_CARD_FIELDS =
  "Add Stripe’s publishable key in Cloudflare, as STRIPE_PUBLISHABLE_KEY. It starts with pk_live_, or with pk_test_ if the secret key is a test key.";

/** What still has to happen before guests can book here. Empty when they can. */
export function whatIsMissing(room: RoomType): string[] {
  return [
    !getStripe() && "Add Stripe’s secret key and webhook secret in Cloudflare.",
    !publishableKey() && NO_CARD_FIELDS,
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
    return { rates, terms: room.terms, cancelDays: room.cancelDays, testMode: inTestMode() };
  } catch (error) {
    console.error("Direct booking is unavailable:", nameOf(error));
    return null;
  }
}

/** The same for the hotel. It has nothing to do with Airbnb. */
export function whatHotelIsMissing({ opensOn, types }: Hotel): string[] {
  return [
    !getStripe() && "Add Stripe’s secret key and webhook secret in Cloudflare.",
    !publishableKey() && NO_CARD_FIELDS,
    !opensOn && "Set the opening date.",
    !types.some((t) => t.terms) && "Write the cancellation terms, on the Rates page.",
    !types.some((t) => t.bookable) && "Turn on “Take bookings on the website”, on the Rates page.",
  ].filter((step) => step !== false);
}

export type HotelOffer = {
  opensOn: Day;
  /** Nights with no room left at all. */
  full: Block[];
  types: { room: RoomType; offer: Offer }[];
  /** All of this is empty or off until the hotel sets it up. */
  plans: Plan[];
  extras: OnlineExtra[];
  deposit: DepositRule | null;
  mostRooms: number;
  rules: Pick<HotelSettings, "longestStay" | "noArrival">;
};

/** Null until the hotel can be booked here. Guests can then only leave their email. */
export const getHotelOffer = cache(async (today: Day): Promise<HotelOffer | null> => {
  try {
    const services = getServices();
    if (!services) return null;
    const { db } = services;
    const hotel = await readHotel(db);
    if (whatHotelIsMissing(hotel).length > 0 || !hotel.opensOn) return null;
    await releaseOldHolds(services);
    const [types, plans, extras, settings] = await Promise.all([
      readRoomTypes(db, HOTEL),
      readPlans(db),
      readOnlineExtras(db),
      readSettings(db),
    ]);
    const onSale = types.filter(({ room }) => room.bookable && room.terms);
    return {
      opensOn: hotel.opensOn,
      full: await fullNights(
        db,
        onSale.map(({ room }) => room.id),
        today,
      ),
      types: onSale.map(({ room, rates }) => ({
        room,
        offer: { rates, terms: room.terms, cancelDays: room.cancelDays, testMode: inTestMode() },
      })),
      plans,
      extras,
      deposit: depositRule(settings),
      mostRooms: settings.mostRooms,
      rules: { longestStay: settings.longestStay, noArrival: settings.noArrival },
    };
  } catch (error) {
    console.error("Hotel booking is unavailable:", nameOf(error));
    return null;
  }
});
