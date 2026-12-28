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
  /** Percentages that are already inside our prices. Placeholders until the accountant confirms. */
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
  /** The last exchange rate used on an invoice, because tax invoices are in rupees. */
  rupees: z.number().min(0).max(10_000).default(0),
  /** Days after check-out until passport details are deleted. 0 keeps them. */
  keepPassportDays: z.number().int().min(0).max(3650).default(0),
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
