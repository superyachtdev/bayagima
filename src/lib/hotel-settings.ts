import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { hotelSettings } from "@/db/schema";
import { HOTEL } from "./hotel";
import { PLAN } from "./table-plan";

const Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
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
  /** Rupees, or other local money, for one dollar, see `src/lib/rupees.ts`. 0 until we have one. */
  rupees: z.number().min(0).max(1_000_000).default(0),
  /** The day that rate is for. Empty for a rate from before we got it online. */
  rateDay: z.string().max(10).default(""),
  /** When we last asked for it, in milliseconds. */
  rateTriedAt: z.number().default(0),
  /** Days after check-out until passport details are deleted. 0 keeps them. */
  keepPassportDays: z.number().int().min(0).max(3650).default(0),
  /** What guests pay to book, in percent. 0 or 100 is everything. */
  depositPercent: z.number().int().min(0).max(100).default(0),
  /** The rest is due this many days before they arrive. 0 is at the hotel. */
  balanceDays: z.number().int().min(0).max(120).default(0),
  /** The most rooms in one booking on the website. */
  mostRooms: z.number().int().min(1).max(5).default(1),
  /** The most nights guests can book on the website. 0 is no limit of our own. */
  longestStay: z.number().int().min(0).max(90).default(0),
  /** Days of the week when nobody can arrive by booking on the website. 0 is Sunday. */
  noArrival: z.array(z.number().int().min(0).max(6)).max(6).default([]),
  /** Guests can fill in who is coming before they arrive, from this many days ahead. 0 is off. */
  checkInDays: z.number().int().min(0).max(60).default(0),
  /** What guests can do on their booking page while they are here. */
  showBill: z.boolean().default(false),
  /** What guests can ask for with one tap. Empty turns requests off. */
  askFor: z.array(z.string().min(1).max(80)).max(12).default([]),
  leaveOnline: z.boolean().default(false),
  /** What to do in a room, for one whose guest leaves and one whose guest stays. Empty is off. */
  cleanLeaving: z.array(z.string().min(1).max(120)).max(30).default([]),
  cleanStaying: z.array(z.string().min(1).max(120)).max(30).default([]),
  /** Money off food and drinks at some hours, in Sri Lanka's time. 0 percent is off. */
  happyPercent: z.number().int().min(0).max(90).default(0),
  happyFrom: Clock.default("17:00"),
  happyUntil: Clock.default("19:00"),
  /** Days of the week, 0 is Sunday. Empty is every day. */
  happyDays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  /** The categories of the menu it is for. Empty is every drink. */
  happyFor: z.array(z.string().max(30)).max(40).default([]),
  /** Where the tables stand, in squares from the top left. Empty hides the plan. */
  tables: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(20),
        seats: z.number().int().min(1).max(30),
        x: z.number().int().min(0).max(PLAN.across - 1),
        y: z.number().int().min(0).max(PLAN.down - 1),
      }),
    )
    .max(PLAN.across * PLAN.down)
    .default([]),
  /** The menu that guests open with a QR code: not there, to read, or to order from at a table. */
  guestMenu: z.enum(["off", "read", "order"]).default("off"),
  /** In the address that the ticket printers ask. Empty is off. */
  printKey: z.string().max(60).default(""),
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
  /** Emails that go by themselves to guests who agreed to news: on their birthday, and a long time after a stay. */
  mailBirthday: z.boolean().default(false),
  birthdayText: z
    .string()
    .max(3000)
    .default("Happy birthday from all of us at Bayagima.\n\nWe hope you have a lovely day."),
  birthdayOffer: z.string().max(20).default(""),
  mailMissed: z.boolean().default(false),
  missedMonths: z.number().int().min(3).max(36).default(11),
  missedText: z
    .string()
    .max(3000)
    .default("It has been a while since you were here.\n\nWe would love to have you back."),
  missedOffer: z.string().max(20).default(""),
  /** After a stay, guests can say on their booking page how it was. */
  askReview: z.boolean().default(false),
  /** Where they can also write it for others, such as our page on Google. Everyone sees the link. */
  reviewLink: z.string().max(300).default(""),
  /** Reports that someone put together, see `src/lib/own-reports.ts`. */
  ownReports: z.array(z.object({ name: z.string().max(60), query: z.string().max(300) })).max(30).default([]),
  /** A box to write to us on the booking page, answered under Inbox, Guest messages. */
  guestChat: z.boolean().default(false),
  /** Who gets an email when a guest writes on the website. Empty for nobody. */
  chatEmails: z.array(z.email()).max(5).default(["contact@bayagima.com", "tim.wood@bayagima.com"]),
  /** The AI drafts answers for staff to check, and translates what guests write. */
  aiHelp: z.boolean().default(false),
  /** What the AI may tell guests: the wifi, breakfast, how to get here. */
  houseFacts: z.string().max(6000).default(""),
  /** Booking sites that go through Channex, see `src/lib/channels.ts`. */
  sites: z
    .object({
      on: z.boolean().default(false),
      property: z.string().max(60).default(""),
      /** Our room type, and its id there. */
      rooms: z.record(z.string(), z.string().max(60)).default({}),
      /** For each site: how much more its price is, and the ids of its rates by our room type. */
      each: z
        .array(
          z.object({
            partnerId: z.number().int(),
            onTop: z.number().min(0).max(100),
            plans: z.record(z.string(), z.string().max(60)),
          }),
        )
        .max(20)
        .default([]),
      /** Shows guests on our site what the same stay costs on the others. */
      compare: z.boolean().default(false),
    })
    .prefault({}),
  /** Languages that guests can read the website in, besides English. */
  languages: z.array(z.string().max(5)).max(12).default([]),
  /** Counts visits and bookings that come from ads. Off in some countries, see `src/lib/ad-tags.ts`. */
  googleTag: z.string().max(30).default(""),
  /** Google Ads counts bookings only with this, next to an id that starts with AW-. */
  adsLabel: z.string().max(60).default(""),
  metaPixel: z.string().max(30).default(""),
  /** Lets the script in Google Ads bring its numbers, see `src/lib/ads.ts`. Empty is off. */
  adsKey: z.string().max(60).default(""),
  /** The accounts of our bookkeeping program, see `src/lib/journal.ts`. */
  accounts: z.record(z.string(), z.string().max(40)).default({}),
  /** Signs the notes to staff phones. Made when the first phone joins. */
  pushKeys: z.object({ public: z.string(), private: z.string() }).nullable().default(null),
  /** How many news emails may leave in a day. Resend's free plan sends 100 emails a day in all. */
  newsPerDay: z.number().int().min(1).max(5000).default(60),
  /** The address of this site, for links in emails that leave while nobody has a page open. */
  url: z.string().max(200).default(""),
  /** Who to call when the internet or this system is down. */
  outagePerson: z.string().max(120).default(""),
});
export type HotelSettings = z.infer<typeof HotelSettings>;

export const depositRule = (s: Pick<HotelSettings, "depositPercent" | "balanceDays">) =>
  s.depositPercent > 0 && s.depositPercent < 100
    ? { percent: s.depositPercent, balanceDays: s.balanceDays }
    : null;

const WEEKDAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
export const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** Why guests can't book these dates on the website, or null if they can. */
export function stayRule(
  s: Pick<HotelSettings, "longestStay" | "noArrival">,
  arrive: string,
  nights: number,
): string | null {
  if (s.noArrival.includes(weekdayOf(arrive))) {
    return `Nobody can check in on ${WEEKDAYS[weekdayOf(arrive)]}. Please choose another day to arrive.`;
  }
  if (s.longestStay > 0 && nights > s.longestStay) {
    return `The longest stay you can book here is ${s.longestStay} nights. For longer, please write to us.`;
  }
  return null;
}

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
