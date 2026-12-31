"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { Id, no, yes, type Result } from "../../forms";
import { requireStaff } from "../../session";
import { getDb } from "@/db";
import { partners } from "@/db/schema";
import { channex, clearSiteProblem, closeSites, syncSites } from "@/lib/channels";
import { HOTEL } from "@/lib/hotel";
import { readSettings, saveSettings } from "@/lib/hotel-settings";
import { savePartner } from "@/lib/partners";
import { readRoomTypes } from "@/lib/rate-store";
import { log } from "@/lib/staff";

/** Setting up booking sites. */

const Key = z.string().trim().max(60).regex(/^[\w-]*$/).default("");
const NOT_AN_ID = "An id from Channex only has letters, numbers and dashes.";

export async function saveSites(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-rates");
  const db = getDb();
  const { sites } = await readSettings(db);
  const types = (await readRoomTypes(db, HOTEL)).map((t) => t.room.id);
  const property = Key.safeParse(form.get("property") ?? "");
  const ids = types.map((id) => [id, Key.safeParse(form.get(`room-${id}`) ?? "")] as const);
  if (!property.success || ids.some(([, k]) => !k.success)) return no(NOT_AN_ID);
  const rooms = Object.fromEntries(ids.filter(([, k]) => k.data).map(([id, k]) => [id, k.data!]));
  const used = Object.values(rooms);
  if (new Set(used).size < used.length) return no("Two of our rooms have the same id there.");
  const on = form.get("on") === "on";
  if (on && (!channex() || !property.data || used.length === 0 || sites.each.length === 0)) {
    return no("Before you turn it on, add the key in Cloudflare, the ids of the hotel and its rooms, and a site.");
  }
  // While the old ids are still known.
  if (sites.on && !on) {
    const problem = await closeSites(db);
    if (problem) return no(`We couldn’t take the rooms off the sites, so it is still on. ${problem}`);
  }
  await saveSettings(db, {
    sites: { ...sites, on, property: property.data, rooms, compare: form.get("compare") === "on" },
  });
  await log(db, who, `Changed the booking sites, ${on ? "on" : "off"}`);
  if (on) await syncSites(db);
  return yes(on ? "Saved. Rooms and prices are on their way." : "Saved.");
}

export async function saveSite(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("hotel-rates");
  const db = getDb();
  const { sites } = await readSettings(db);
  const id = Id.safeParse(form.get("id"));
  if (id.success && form.get("do") === "remove") {
    if (sites.on) return no("Turn the booking sites off first, so that the site closes too.");
    await saveSettings(db, { sites: { ...sites, each: sites.each.filter((s) => s.partnerId !== id.data) } });
    await log(db, who, "Took a booking site off");
    return yes("It is off the list.");
  }
  const types = (await readRoomTypes(db, HOTEL)).map((t) => t.room.id);
  const input = z
    .object({
      name: z.string().trim().min(2).max(60),
      commissionPercent: z.coerce.number().int().min(0).max(60),
      onTop: z.coerce.number().min(0).max(100),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the name and the percentages.");
  const { name, commissionPercent, onTop } = input.data;
  const ids = types.map((t) => [t, Key.safeParse(form.get(`plan-${t}`) ?? "")] as const);
  if (ids.some(([, k]) => !k.success)) return no(NOT_AN_ID);
  const plans = Object.fromEntries(ids.filter(([, k]) => k.data).map(([t, k]) => [t, k.data!]));
  if (/airbnb/i.test(name)) return no("Airbnb is only for the villa, and has its own link under Villa dates.");
  const others = sites.each.filter((s) => !id.success || s.partnerId !== id.data);
  if (others.some((s) => Object.values(s.plans).some((p) => Object.values(plans).includes(p)))) {
    return no("Another site already has that rate id. Each site needs its own.");
  }
  // One that bookings came from before is in the list already.
  const [known] = id.success
    ? []
    : await db.select().from(partners).where(and(eq(partners.kind, "site"), eq(partners.name, name)));
  const partnerId = id.success ? id.data : known?.id;
  if (partnerId && others.some((s) => s.partnerId === partnerId)) return no("That site is on the list already.");
  const saved = (await savePartner(db, partnerId ?? null, { kind: "site", name, commissionPercent }))!;
  await saveSettings(db, { sites: { ...sites, each: [...others, { partnerId: saved, onTop, plans }] } });
  await log(db, who, `Saved the booking site ${name}`);
  return yes("Saved.");
}

export async function solveSiteBooking(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("book");
  const db = getDb();
  await clearSiteProblem(db, z.string().max(100).catch("").parse(form.get("id")));
  await log(db, who, "Sorted out a booking from a booking site");
  return yes("Done.");
}
