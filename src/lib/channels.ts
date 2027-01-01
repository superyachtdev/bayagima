import "server-only";
import { and, eq, gte, inArray, like, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { bookingNights, bookings, partners, rooms, siteBookings } from "@/db/schema";
import { takePayment } from "./bills";
import { cancelBooking, readBooking } from "./bookings";
import { addDays, formatDay, nightsBetween, todayInSriLanka, type Day } from "./dates";
import { addStay, moveStay } from "./front-desk";
import { freeUnits, HOTEL, readHotel } from "./hotel";
import { readSettings, weekdayOf, type HotelSettings } from "./hotel-settings";
import { oneLine } from "./letter";
import { readState, writeState } from "./outside";
import { tellPhones } from "./push";
import { readRoomTypes } from "./rate-store";
import { money, rateOf, type Rates } from "./rates";
import { isFirst } from "./place";

/**
 * Booking sites such as Booking.com. We don't talk to each of them: Channex does, and we tell
 * Channex how many rooms are free and what they cost, and fetch the bookings it has. The villa
 * never goes there. Nothing happens until Channex's key is set and a manager turned this on.
 */

/** How far ahead guests can book on other sites. */
const DAYS = 365;
const KEY = "sites";

export type Sites = HotelSettings["sites"];
export type Site = Sites["each"][number];

export function channex() {
  if (!isFirst()) return null;
  const key = process.env.CHANNEX_KEY?.trim();
  const url = process.env.CHANNEX_URL?.trim().replace(/\/+$/, "");
  return key && url?.startsWith("https://") ? { key, url } : null;
}

/** What a night costs on a site: with the service fee, which we add ourselves, and in whole dollars. */
export const sitePrice = (rates: Rates, night: Day, onTop: number) =>
  Math.ceil(
    Math.round(
      rateOf(rates, night).nightlyCents * (1 + rates.servicePercent / 100) * (1 + onTop / 100),
    ) / 100,
  ) * 100;

export const siteTotal = (rates: Rates, arrive: Day, leave: Day, onTop: number) => {
  let cents = 0;
  for (let day = arrive; day < leave; day = addDays(day, 1)) cents += sitePrice(rates, day, onTop);
  return cents;
};

type State = { error: string; okAt: number };
export async function readSitesState(db: Db): Promise<State> {
  const row = await readState(db, KEY);
  return row ? (JSON.parse(row.value) as State) : { error: "", okAt: 0 };
}

async function call(path: string, body?: unknown): Promise<unknown> {
  const settings = channex();
  if (!settings) throw new Error("Channex is not set up");
  const answer = await fetch(`${settings.url}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "user-api-key": settings.key, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const said = (await answer.json().catch(() => null)) as { meta?: { warnings?: unknown[] } } | null;
  if (!answer.ok) throw new Error(`Channex answered ${answer.status}`);
  // It takes what it understands, and warns about the rest with a 200.
  if (said?.meta?.warnings?.length) {
    throw new Error(`Channex didn’t take everything: ${JSON.stringify(said.meta.warnings).slice(0, 160)}`);
  }
  return said;
}

// ---------------------------------------------------------------- what we tell the sites

/** How many rooms of each type are free on each night. */
async function readFree(db: Db, today: Day) {
  const hotel = await readHotel(db);
  const sold = await db
    .select({
      roomTypeId: bookingNights.roomTypeId,
      night: bookingNights.night,
      count: sql<number>`count(*)`,
    })
    .from(bookingNights)
    .innerJoin(
      rooms,
      and(eq(rooms.roomTypeId, bookingNights.roomTypeId), eq(rooms.unit, bookingNights.unit), eq(rooms.active, true)),
    )
    .where(and(gte(bookingNights.night, today), lt(bookingNights.night, addDays(today, DAYS))))
    .groupBy(bookingNights.roomTypeId, bookingNights.night);
  const taken = new Map(sold.map((s) => [`${s.roomTypeId} ${s.night}`, s.count]));
  return (roomTypeId: string, night: Day) => {
    if (!hotel.opensOn || night < hotel.opensOn) return 0;
    const all = hotel.types.find((t) => t.id === roomTypeId)?.rooms.length ?? 0;
    return Math.max(all - (taken.get(`${roomTypeId} ${night}`) ?? 0), 0);
  };
}

type Days = Record<Day, string>;
/** The days that changed, as periods with the same value, both days included. */
export function changesOf(before: Days, now: Days): { from: Day; to: Day; value: string }[] {
  const found: { from: Day; to: Day; value: string }[] = [];
  for (const day of Object.keys(now).sort()) {
    if (before[day] === now[day]) continue;
    const last = found.at(-1);
    if (last && last.value === now[day] && addDays(last.to, 1) === day) last.to = day;
    else found.push({ from: day, to: day, value: now[day] });
  }
  return found;
}

const readDays = async (db: Db, key: string) => {
  const row = await readState(db, key);
  return row ? (JSON.parse(row.value) as Days) : {};
};

/** Sends free rooms and prices, but only what is not there yet. */
async function push(db: Db, sites: Sites, settings: HotelSettings, today: Day, now: Date) {
  const [free, types] = await Promise.all([readFree(db, today), readRoomTypes(db, HOTEL)]);
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i));
  const make = (value: (day: Day) => string) => Object.fromEntries(days.map((d) => [d, value(d)]));

  const send = async <T>(
    path: string,
    wanted: { key: string; days: Days; row: (value: string) => T }[],
  ) => {
    const before = await Promise.all(wanted.map((w) => readDays(db, w.key)));
    const values = wanted.flatMap((w, i) =>
      changesOf(before[i], w.days).map(({ from, to, value }) => ({
        property_id: sites.property,
        date_from: from,
        date_to: to,
        ...w.row(value),
      })),
    );
    if (values.length === 0) return;
    await call(path, { values });
    for (const w of wanted) await writeState(db, w.key, JSON.stringify(w.days), now);
  };

  const mapped = types.filter(({ room }) => sites.rooms[room.id]);
  await send(
    "/availability",
    mapped.map(({ room }) => ({
      key: `rooms:${sites.rooms[room.id]}`,
      days: make((day) => String(free(room.id, day))),
      row: (value) => ({ room_type_id: sites.rooms[room.id], availability: Number(value) }),
    })),
  );
  await send(
    "/restrictions",
    sites.each.flatMap((site) =>
      mapped
        .filter(({ room }) => site.plans[room.id])
        .map(({ room, rates }) => ({
          key: `prices:${site.plans[room.id]}`,
          days: make((day) => {
            const closed =
              settings.noArrival.includes(weekdayOf(day)) || day < addDays(today, room.noticeDays);
            return [sitePrice(rates, day, site.onTop), rateOf(rates, day).minNights, Number(closed), settings.longestStay].join(" ");
          }),
          row: (value) => {
            const [cents, min, closed, longest] = value.split(" ").map(Number);
            return {
              rate_plan_id: site.plans[room.id],
              rate: (cents / 100).toFixed(2),
              min_stay_arrival: min,
              closed_to_arrival: closed === 1,
              ...(longest > 0 ? { max_stay: longest } : {}),
            };
          },
        })),
    ),
  );
}

// ---------------------------------------------------------------- what the sites tell us

const Amount = z.union([z.string(), z.number()]).nullish().transform((v) => Math.round(Number(v ?? 0) * 100) || 0);
const Revision = z.object({
  id: z.string(),
  attributes: z.object({
    booking_id: z.string(),
    unique_id: z.string().nullish(),
    ota_reservation_code: z.string().nullish(),
    ota_name: z.string().nullish(),
    status: z.enum(["new", "modified", "cancelled"]),
    currency: z.string().nullish(),
    amount: Amount,
    ota_commission: Amount,
    payment_collect: z.string().nullish(),
    notes: z.string().nullish(),
    customer: z
      .object({
        name: z.string().nullish(),
        surname: z.string().nullish(),
        mail: z.string().nullish(),
        phone: z.string().nullish(),
      })
      .nullish(),
    rooms: z
      .array(
        z.object({
          room_type_id: z.string().nullish(),
          checkin_date: z.iso.date(),
          checkout_date: z.iso.date(),
          amount: Amount,
          occupancy: z
            .object({ adults: z.number().int().nullish(), children: z.number().int().nullish(), infants: z.number().int().nullish() })
            .nullish(),
        }),
      )
      .default([]),
  }),
});
type News = z.infer<typeof Revision>;

/** The site in our list of partners. Its name there and here only has to be the same letters. */
async function findSite(db: Db, name: string) {
  const letters = (text: string) => text.toLowerCase().replace(/\.com$|[^a-z0-9]/g, "");
  const known = await db.select().from(partners).where(eq(partners.kind, "site"));
  const found = known.find((p) => letters(p.name) === letters(name));
  if (found) return found;
  const [made] = await db.insert(partners).values({ kind: "site", name }).returning();
  return made;
}

const WHO = "Booking site";

/** Works one piece of news into our bookings. What it can't do by itself is left for staff. */
export async function takeNews(db: Db, news: News, settings: HotelSettings, now = new Date()): Promise<void> {
  const a = news.attributes;
  const siteRef = a.ota_reservation_code || a.unique_id || a.booking_id;
  const site = await findSite(db, a.ota_name || "Booking site");
  const known = await db.select().from(siteBookings).where(like(siteBookings.id, `${a.booking_id}:%`));
  // Only when every room was saved. If we stopped halfway, the rest still has to happen.
  const rooms = a.status === "cancelled" ? 1 : Math.max(a.rooms.length, 1);
  if (known.length >= rooms && known.every((k) => k.revision === news.id)) return;
  const name =
    oneLine([a.customer?.name, a.customer?.surname].filter(Boolean).join(" ")).slice(0, 120) || "Guest";
  const day = (d: Day) => formatDay(d, { day: "numeric", month: "short", year: "numeric" });

  const save = (id: string, bookingId: string | null, about: string, problem = "") =>
    db
      .insert(siteBookings)
      .values({ id, siteRef, site: site.name, revision: news.id, bookingId, about, problem, at: now })
      .onConflictDoUpdate({
        target: siteBookings.id,
        set: { revision: news.id, bookingId, about, problem, at: now },
      });

  /** Frees the room. Money that the site took was never ours, so it goes out of the books again. */
  const callOff = async (row: (typeof known)[number]) => {
    const booking = row.bookingId ? await readBooking(db, row.bookingId) : undefined;
    if (booking?.status !== "confirmed") return save(row.id, row.bookingId, row.about);
    const done = await cancelBooking(
      { db, stripe: null },
      booking.id,
      booking.stripePayment ? 0 : booking.paidCents,
      { who: WHO, method: "booking site" },
      now,
    );
    return save(
      row.id,
      row.bookingId,
      row.about,
      done ? "" : `${site.name} says it is cancelled, but the guest has checked in here.`,
    );
  };

  if (a.status === "cancelled") {
    for (const row of known) await callOff(row);
    return;
  }

  const ourType = new Map(Object.entries(settings.sites.rooms).map(([ours, theirs]) => [theirs, ours]));
  const isPaidThere = a.payment_collect === "ota";
  const percent =
    a.ota_commission > 0 && a.amount > 0
      ? Math.min(Math.round((a.ota_commission / a.amount) * 100), 100)
      : site.commissionPercent;
  const types = await readRoomTypes(db, HOTEL);

  for (const [i, r] of a.rooms.entries()) {
    const id = `${a.booking_id}:${i}`;
    const row = known.find((k) => k.id === id);
    const about = `${name}, ${day(r.checkin_date)} to ${day(r.checkout_date)}, ${site.name} ${siteRef}`;
    const roomTypeId = ourType.get(r.room_type_id ?? "");
    const type = types.find((t) => t.room.id === roomTypeId);
    if (!roomTypeId || !type || nightsBetween(r.checkin_date, r.checkout_date) < 1) {
      await save(id, row?.bookingId ?? null, about, "We don’t know which of our rooms this is for.");
      continue;
    }
    const onTop = settings.sites.each.find((s) => s.partnerId === site.id)?.onTop ?? 0;
    const inOurs = (a.currency ?? "").toLowerCase() === type.room.currency;
    const sent = r.amount || Math.round(a.amount / a.rooms.length);
    const totalCents = inOurs ? sent : siteTotal(type.rates, r.checkin_date, r.checkout_date, onTop);
    const priceProblem = inOurs
      ? ""
      : `The price came as ${money(sent, a.currency || "eur")}, so we put in our own. Please check it.`;
    const stay = { start: r.checkin_date, end: r.checkout_date };
    const note = [
      isPaidThere && `Paid to ${site.name}. Don’t take money for the room.`,
      a.notes && oneLine(a.notes).slice(0, 1500),
    ]
      .filter(Boolean)
      .join("\n");
    const adults = Math.max(r.occupancy?.adults ?? 1, 1);
    const children = (r.occupancy?.children ?? 0) + (r.occupancy?.infants ?? 0);
    const email = z.email().safeParse(a.customer?.mail?.trim().toLowerCase());
    const person = {
      name,
      email: email.success ? email.data : "",
      phone: oneLine(a.customer?.phone ?? "").slice(0, 40),
      note,
      adults,
      children,
    };

    let bookingId = row?.bookingId ?? null;
    const before = bookingId ? await readBooking(db, bookingId) : undefined;
    let problem = priceProblem;
    if (before?.status === "confirmed") {
      const isSame =
        before.roomTypeId === roomTypeId &&
        before.startsOn === stay.start &&
        before.endsOn === stay.end &&
        before.totalCents === totalCents;
      if (!isSame && !(await moveTo(db, before.id, roomTypeId, stay, totalCents, todayInSriLanka(now)))) {
        await save(id, before.id, about, `${site.name} changed it, but we have no room free for that. Please talk to the guest.`);
        continue;
      }
      await db.update(bookings).set(person).where(eq(bookings.id, before.id));
    } else {
      // One that we saved the last time, just before something went wrong.
      const [lost] = await db
        .select({ id: bookings.id })
        .from(bookings)
        .where(
          and(
            eq(bookings.siteRef, siteRef),
            eq(bookings.partnerId, site.id),
            eq(bookings.status, "confirmed"),
            eq(bookings.roomTypeId, roomTypeId),
            sql`not exists (select 1 from ${siteBookings} where ${siteBookings.bookingId} = ${bookings.id})`,
          ),
        );
      bookingId = lost?.id ?? await addStay(
        db,
        {
          ...person,
          siteRef,
          roomTypeId,
          stay,
          currency: type.room.currency,
          totalCents,
          terms: `Booked on ${site.name}. Its terms apply.`,
          cameFrom: "site",
          partnerId: site.id,
          commissionPercent: percent,
        },
        now,
      );
      if (!bookingId) {
        await save(id, null, about, "No room is free on these nights. Please find one, or call the guest.");
        continue;
      }
    }
    if (isPaidThere) {
      const paid = (await readBooking(db, bookingId!))!.paidCents;
      const payment = { bookingId: bookingId!, bill: 1, method: "booking site" as const, who: WHO };
      if (paid !== totalCents) await takePayment(db, { ...payment, cents: totalCents - paid }, now);
    }
    if (!problem && before?.arrivedAt) problem = `${site.name} changed something. Please check the booking.`;
    await save(id, bookingId, about, problem);
  }
  // A room that is no longer part of the booking.
  for (const row of known) {
    if (Number(row.id.split(":").at(-1)) >= a.rooms.length) await callOff(row);
  }
}

/** Other dates or another type: in the same room if that is free, or else in any. */
async function moveTo(db: Db, id: string, roomTypeId: string, stay: { start: Day; end: Day }, totalCents: number, today: Day) {
  const [now] = await db
    .select({ roomTypeId: bookingNights.roomTypeId, unit: bookingNights.unit })
    .from(bookingNights)
    .where(eq(bookingNights.bookingId, id))
    .orderBy(sql`${bookingNights.night} desc`)
    .limit(1);
  const units = [
    ...(now?.roomTypeId === roomTypeId ? [now.unit] : []),
    ...(await freeUnits(db, roomTypeId, stay.start, stay.end)),
  ];
  for (const unit of units) {
    if (await moveStay(db, id, { room: { roomTypeId, unit }, stay, totalCents }, today)) return true;
  }
  return false;
}

/** Fetches what is new. Only what we have saved is ticked off there. */
async function pull(db: Db, settings: HotelSettings, now: Date) {
  const property = encodeURIComponent(settings.sites.property);
  const said = (await call(
    `/booking_revisions/feed?filter[property_id]=${property}&order[inserted_at]=asc`,
  )) as { data?: unknown[] } | null;
  let odd = "";
  for (const item of said?.data ?? []) {
    const news = Revision.safeParse(item);
    if (!news.success) {
      // Left there, so that it isn't lost, and the others go on.
      odd = "A booking came in a form we can’t read. Please look in Channex.";
      continue;
    }
    await takeNews(db, news.data, settings, now);
    await call(`/booking_revisions/${encodeURIComponent(news.data.id)}/ack`, {});
    await tellPhones(db, "bookings");
  }
  if (odd) throw new Error(odd);
}

/** Every five minutes: first what the sites sold, then what is left. Never throws. */
export async function syncSites(db: Db, now = new Date()): Promise<void> {
  const settings = await readSettings(db);
  if (!settings.sites.on || !settings.sites.property || !channex()) return;
  const errors: string[] = [];
  for (const step of [
    () => pull(db, settings, now),
    // Even when a booking could not be read, the rooms that are gone have to close.
    () => push(db, settings.sites, settings, todayInSriLanka(now), now),
  ]) {
    try {
      await step();
    } catch (error) {
      errors.push(error instanceof Error ? error.message.slice(0, 200) : "unknown");
    }
  }
  if (errors.length > 0) console.error("The booking sites are not up to date");
  const { okAt } = await readSitesState(db);
  const state: State = { error: errors.join(". "), okAt: errors.length > 0 ? okAt : now.getTime() };
  await writeState(db, KEY, JSON.stringify(state), now);
}

/** Stops selling there: every room we have told them about goes to none. */
export async function closeSites(db: Db, now = new Date()): Promise<string | null> {
  const { sites } = await readSettings(db);
  const today = todayInSriLanka(now);
  const ids = Object.values(sites.rooms).filter(Boolean);
  if (!channex() || !sites.property || ids.length === 0) return null;
  try {
    await call("/availability", {
      values: ids.map((id) => ({
        property_id: sites.property,
        room_type_id: id,
        date_from: today,
        date_to: addDays(today, DAYS - 1),
        availability: 0,
      })),
    });
    // So that turning it on again sends everything.
    for (const id of ids) await writeState(db, `rooms:${id}`, "{}", now);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Channex could not be reached";
  }
}

export const readSiteProblems = (db: Db) =>
  db.select().from(siteBookings).where(sql`${siteBookings.problem} <> ''`).orderBy(siteBookings.at);
export const clearSiteProblem = (db: Db, id: string) =>
  db.update(siteBookings).set({ problem: "" }).where(eq(siteBookings.id, id));

export const readSiteNames = async (db: Db, ids: number[]) =>
  ids.length === 0
    ? new Map<number, string>()
    : new Map(
        (await db.select({ id: partners.id, name: partners.name }).from(partners).where(inArray(partners.id, ids))).map(
          (p) => [p.id, p.name],
        ),
      );

/**
 * What this stay costs on the sites where it costs more than here. Only while they really have our
 * prices, so that what we show is true.
 */
export async function compareSites(db: Db, rates: Rates, arrive: Day, leave: Day, ours: number, now = new Date()) {
  const { sites } = await readSettings(db);
  if (!sites.on || !sites.compare || !channex()) return [];
  const { okAt } = await readSitesState(db);
  if (now.getTime() - okAt > 24 * 3600_000) return [];
  const names = await readSiteNames(db, sites.each.map((s) => s.partnerId));
  return sites.each
    .map((s) => ({ name: names.get(s.partnerId) ?? "", cents: siteTotal(rates, arrive, leave, s.onTop) }))
    .filter((s) => s.name && s.cents > ours);
}
