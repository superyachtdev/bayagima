import "server-only";
import { z } from "zod";
import type { Db } from "@/db";
import { hotelSignups } from "@/db/schema";

const Email = z.string().trim().toLowerCase().max(254).pipe(z.email());

/** Saves the address once. Returns false if it is not an email address. */
export async function saveHotelSignup(db: Db, input: unknown): Promise<boolean> {
  const email = Email.safeParse(input);
  if (!email.success) return false;
  await db.insert(hotelSignups).values({ email: email.data }).onConflictDoNothing();
  return true;
}
