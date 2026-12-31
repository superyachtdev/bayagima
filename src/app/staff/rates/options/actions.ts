"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { Id, Money, no, yes, type Result } from "../../forms";
import { requireStaff } from "../../session";
import { getDb } from "@/db";
import { extras, ratePlans } from "@/db/schema";
import { readExtras } from "@/lib/bills";
import { HOTEL } from "@/lib/hotel";
import { saveSettings } from "@/lib/hotel-settings";
import { readRoomType, saveRoomType } from "@/lib/rate-store";
import { money } from "@/lib/rates";
import { log } from "@/lib/staff";

const text = (max: number) => z.string().trim().max(max).default("");
const whole = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const tick = z
  .literal("on")
  .optional()
  .transform((value) => value === "on");

export async function savePlan(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-rates");
  const db = getDb();
  const id = Id.safeParse(form.get("id"));
  if (id.success && form.get("do") === "remove") {
    const [gone] = await db
      .update(ratePlans)
      .set({ active: false })
      .where(eq(ratePlans.id, id.data))
      .returning();
    if (gone) await log(db, who, `Stopped offering the rate ${gone.name}`);
    return yes("Guests can’t choose it any more. Bookings that have it stay as they are.");
  }
  const input = z
    .object({
      name: text(60).pipe(z.string().min(2)),
      about: text(200),
      percentOff: whole(0, 90).default(0),
      guestCents: Money.default(0),
      terms: text(2000),
      cancelDays: z.union([z.literal("").transform(() => null), whole(1, 365)]).default(null),
      payInFull: tick,
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the name and the numbers.");
  const plan = input.data;
  if (plan.cancelDays !== null && !plan.terms) {
    return no("The days to cancel only count with terms of its own, so write those too.");
  }
  if (id.success) await db.update(ratePlans).set(plan).where(eq(ratePlans.id, id.data));
  else await db.insert(ratePlans).values(plan);
  await log(
    db,
    who,
    `${id.success ? "Changed" : "Added"} the rate ${plan.name}: ${plan.percentOff}% off, ${money(plan.guestCents, "usd")} per guest and night`,
  );
  return yes(id.success ? "Saved." : "Added. Guests can choose it now.");
}

export async function saveOnlineExtras(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-rates");
  const db = getDb();
  const ticked = form.getAll("online").map(String);
  const all = await readExtras(db);
  const Per = z.enum(["stay", "night", "guest", "guest-night"]);
  const changes = all.flatMap((extra) => {
    // Someone may have added an extra since this page was opened.
    const per = Per.safeParse(form.get(`per-${extra.id}`));
    const online = ticked.includes(String(extra.id));
    if (!per.success || (extra.online === online && extra.per === per.data)) return [];
    return [db.update(extras).set({ online, per: per.data }).where(eq(extras.id, extra.id))];
  });
  const [first, ...rest] = changes;
  if (!first) return yes("Saved.");
  await db.batch([first, ...rest]);
  const names = all.filter((e) => ticked.includes(String(e.id))).map((e) => e.name);
  await log(db, who, `Extras to add while booking: ${names.join(", ") || "none"}`);
  return yes("Saved.");
}

export async function saveBookingSettings(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-rates");
  const input = z
    .object({
      depositPercent: whole(0, 100),
      balanceDays: whole(0, 120),
      mostRooms: whole(1, 5),
      checkInDays: whole(0, 60),
      longestStay: whole(0, 90),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the numbers.");
  const noArrival = z
    .array(whole(0, 6))
    .max(6)
    .safeParse(form.getAll("noArrival"));
  if (!noArrival.success) return no("Guests must be able to arrive on at least one day of the week.");
  const s = { ...input.data, noArrival: noArrival.data };
  const db = getDb();
  await saveSettings(db, s);
  await log(
    db,
    who,
    `Set booking on the website: deposit ${s.depositPercent}%, the rest ${s.balanceDays} days before, up to ${s.mostRooms} rooms, online check-in from ${s.checkInDays} days before`,
  );
  return yes("Saved. The website uses it from now on.");
}

export async function saveExtraGuests(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-rates");
  const found = await readRoomType(getDb(), String(form.get("room") ?? "")).catch(() => null);
  if (found?.room.propertyId !== HOTEL) return no("That room type no longer exists.");
  const input = z
    .object({ includedGuests: whole(0, 12), extraAdultCents: Money, extraChildCents: Money })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the numbers.");
  const db = getDb();
  await saveRoomType(db, found.room.id, input.data);
  const { includedGuests, extraAdultCents, extraChildCents } = input.data;
  const say = (cents: number) => money(cents, found.room.currency);
  await log(
    db,
    who,
    includedGuests > 0
      ? `Set extra guests in ${found.room.name}: above ${includedGuests}, ${say(extraAdultCents)} an adult and ${say(extraChildCents)} a child each night`
      : `Extra guests in ${found.room.name} cost nothing more`,
  );
  return yes("Saved.");
}

/** One thing on each line, as people type it. */
const lines = (form: FormData, name: string) =>
  String(form.get(name) ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

export async function saveGuestPage(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-rates");
  const asks = z.array(z.string().max(80)).max(12).safeParse(lines(form, "askFor"));
  if (!asks.success) return no("Please keep it to 12 short lines.");
  const db = getDb();
  await saveSettings(db, {
    showBill: form.get("showBill") === "on",
    leaveOnline: form.get("leaveOnline") === "on",
    askFor: asks.data,
  });
  await log(db, who, "Changed what guests can do on their page during the stay");
  return yes("Saved.");
}
