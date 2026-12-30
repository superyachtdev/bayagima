import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { hotelSettings } from "@/db/schema";
import { HOTEL } from "./hotel";

const percent = z.number().min(0).max(100);

/** Everything has a default, so new settings can be added without touching what is saved. */
export const HotelSettings = z.object({
  /** Who issues the invoices. */
  company: z.string().max(120).default("Bayagima Hotel"),
  address: z.string().max(300).default(""),
  phone: z.string().max(40).default(""),
  taxNumber: z.string().max(20).default(""),
  /**
   * Percentages. Service is added to the price of a room when a guest books, and is inside the
   * total from then on. The others are inside every price. Placeholders until the accountant confirms.
   */
  service: percent.default(10),
  otherTax: percent.default(0),
  vat: percent.default(18),
  /** Off until the accountant has confirmed all of this. Invoices are marked as samples before. */
  confirmed: z.boolean().default(false),
  /** The middle part of an invoice number. */
  invoiceCode: z
    .string()
    .regex(/^[A-Z0-9]{1,15}$/)
    .default("HOTEL"),
  /** Rupees for one dollar, see `src/lib/rupees.ts`. 0 until we have one. */
  rupees: z.number().min(0).max(10_000).default(0),
  /** The day that rate is for. Empty for a rate from before we got it online. */
  rateDay: z.string().max(10).default(""),
  /** When we last asked for it, in milliseconds. */
  rateTriedAt: z.number().default(0),
  /** Days after check-out until passport details are deleted. 0 keeps them. */
  keepPassportDays: z.number().int().min(0).max(3650).default(0),
  /** The emails around a stay. Off until a manager has read the words and turned them on. */
  mailBefore: z.boolean().default(false),
  beforeDays: z.number().int().min(1).max(14).default(3),
  beforeText: z
    .string()
    .max(3000)
    .default(
      "We’re getting your room ready.\n\nPlease tell us if anyone has an allergy, or if there is anything we can prepare for you.",
    ),
  mailAfter: z.boolean().default(false),
  afterText: z
    .string()
    .max(3000)
    .default(
      "It was good to have you here.\n\nWhat did you like, and what should we do better? Just reply to this email. We read every answer.",
    ),
  /** An offer code for the thank-you email, only shown to people who agreed to get offers. */
  afterOffer: z.string().max(20).default(""),
  /** How many news emails may leave in a day. Resend's free plan sends 100 emails a day in all. */
  newsPerDay: z.number().int().min(1).max(5000).default(60),
  /** The address of this site, for links in emails that leave while nobody has a page open. */
  url: z.string().max(200).default(""),
  /** Who to call when the internet or this system is down. */
  outagePerson: z.string().max(120).default(""),
});
export type HotelSettings = z.infer<typeof HotelSettings>;

export async function readSettings(db: Db): Promise<HotelSettings> {
  const [row] = await db.select().from(hotelSettings).where(eq(hotelSettings.id, HOTEL));
  return HotelSettings.parse(row?.value ?? {});
}

export async function saveSettings(db: Db, changes: Partial<HotelSettings>): Promise<void> {
  const value = HotelSettings.parse({ ...(await readSettings(db)), ...changes });
  await db
    .insert(hotelSettings)
    .values({ id: HOTEL, value })
    .onConflictDoUpdate({ target: hotelSettings.id, set: { value } });
}
