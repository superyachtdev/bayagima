"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "../session";
import { getDb } from "@/db";
import { saveSettings } from "@/lib/hotel-settings";
import { isFirst } from "@/lib/place";
import { log } from "@/lib/staff";

/** Makes the key for the script in Google Ads. An earlier script stops working. */
export async function connectAds(): Promise<void> {
  const who = await requireStaff("ads");
  if (!isFirst()) redirect("/staff/today");
  await saveSettings(getDb(), { adsKey: randomBytes(24).toString("base64url") });
  await log(getDb(), who, "Made a new script for Google Ads");
  revalidatePath("/staff/ads");
}
