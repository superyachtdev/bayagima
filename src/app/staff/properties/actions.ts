"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { no, yes, type Result } from "../forms";
import { requireDirector } from "../session";
import { findCountry } from "@/content/countries";
import { getMainDb } from "@/db";
import { FIRST } from "@/lib/place";
import { addPlace, readPlaces, readSpares, removePlace, renamePlace } from "@/lib/properties";
import { log } from "@/lib/staff";

const Names = z.object({
  name: z.string().trim().min(2).max(60),
  town: z.string().trim().min(2).max(60),
});

export async function newProperty(_: Result, form: FormData): Promise<Result> {
  const who = await requireDirector();
  const names = Names.safeParse(Object.fromEntries(form));
  if (!names.success) return no("Please enter the name and the town.");
  const country = findCountry(String(form.get("country")));
  if (!country) return no("Please choose the country.");
  const timeZone = String(form.get("timeZone") || country.zones[0]);
  if (!country.zones.includes(timeZone)) return no("Please choose the time zone again.");

  const main = getMainDb();
  const { name, town } = names.data;
  if ((await readPlaces(main)).some((p) => p.name.toLowerCase() === name.toLowerCase())) {
    return no("There is another property with that name.");
  }
  const added = await addPlace(main, readSpares(), {
    name,
    town,
    country: country.code,
    timeZone,
    currency: country.currency,
  });
  if (!added) return no("There is no room for another property yet. It takes a small change to the system first.");
  await log(main, who, `Added the property ${name}, ${town}, ${country.name}`);
  redirect(`/staff/properties?added=${added.slot}`);
}

export async function renameProperty(_: Result, form: FormData): Promise<Result> {
  const who = await requireDirector();
  const names = Names.safeParse(Object.fromEntries(form));
  if (!names.success) return no("Please enter the name and the town.");
  const main = getMainDb();
  const slot = String(form.get("slot"));
  const all = await readPlaces(main);
  const { name, town } = names.data;
  if (all.some((p) => p.slot !== slot && p.name.toLowerCase() === name.toLowerCase())) {
    return no("There is another property with that name.");
  }
  if (!(await renamePlace(main, slot, name, town))) return no("That property no longer exists.");
  await log(main, who, `Renamed the property ${all.find((p) => p.slot === slot)?.name} to ${name}, ${town}`);
  return yes("Saved.");
}

export async function removeProperty(_: Result, form: FormData): Promise<Result> {
  const who = await requireDirector();
  const main = getMainDb();
  const place = (await readPlaces(main)).find((p) => p.slot === String(form.get("slot")));
  if (!place || place.slot === FIRST.slot) return no("That property no longer exists.");
  if (!(await removePlace(main, readSpares(), place.slot))) {
    return no("This property has bookings or guests, so it can’t be removed here.");
  }
  await log(main, who, `Removed the property ${place.name}`);
  refresh();
  return yes(`${place.name} is removed.`);
}
