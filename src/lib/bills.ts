import "server-only";
import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { billNames, bookings, charges, dayCloses, extras, invoices, payments, roomTypes } from "@/db/schema";
import { formatDay, todayInSriLanka, type Day, leavesOn } from "./dates";
import { HOTEL } from "./hotel";
import type { HotelSettings } from "./hotel-settings";
import { inRupees } from "./rupees";
import { taxesInside, type TaxParts } from "./taxes";

/**
 * Bills of hotel bookings. A booking has bill 1, with the price of the room, and more if the
 * guests want to split it. What a guest owes is always worked out from the lines and payments,
 * and every rule is checked inside the statement that writes, so two people at once cannot break it.
 */

type Booking = typeof bookings.$inferSelect;
export type Charge = typeof charges.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type Method = Payment["method"];
export type Invoice = typeof invoices.$inferSelect;

// ---------------------------------------------------------------- pieces of SQL

/** The day that new lines count for: today, or tomorrow once today's books are closed. */
export const businessDay = (today: Day) =>
  sql`max(${today}, coalesce((select date(max(${dayCloses.day}), '+1 day') from ${dayCloses}), ${today}))`;

/** One hotel booking that is not over, a table, or the villa’s tab, as the condition for writing something on its bill. */
export const running = (id: string) => sql`exists (select 1 from ${bookings}
  where ${bookings.id} = ${id} and (${bookings.status} = 'walk-in' or (${bookings.status} = 'confirmed' and ${bookings.roomTypeId} in
    (select ${roomTypes.id} from ${roomTypes} where ${roomTypes.propertyId} = ${HOTEL}))))`;

/** An invoice locks its bill until a credit note calls it off. */
export const isUnlocked = (id: string, bill: number) => sql`not exists (select 1
  from ${invoices} as i where i.booking_id = ${id} and i.bill = ${bill} and i.credits_number is null
  and not exists (select 1 from ${invoices} as c where c.credits_number = i.number))`;

const billTotal = (id: string, bill: number) => sql`(
  (select ${bill === 1 ? sql`${bookings.totalCents}` : sql`0`} from ${bookings} where ${bookings.id} = ${id})
  + (select coalesce(sum(${charges.cents}), 0) from ${charges}
    where ${charges.bookingId} = ${id} and ${charges.bill} = ${bill}))`;

const billPaid = (id: string, bill: number) => sql`(select coalesce(sum(${payments.cents}), 0)
  from ${payments} where ${payments.bookingId} = ${id} and ${payments.bill} = ${bill})`;

/** Brings the booking's own totals in line with its rows. Goes in the same batch as a new row. */
export const addUp = (db: Db, id: string) =>
  db
    .update(bookings)
    .set({
      extrasCents: sql`(select coalesce(sum(${charges.cents}), 0) from ${charges} where ${charges.bookingId} = ${id})`,
      paidCents: sql`(select coalesce(sum(${payments.cents}), 0) from ${payments} where ${payments.bookingId} = ${id})`,
    })
    .where(and(eq(bookings.id, id), running(id)));

type NewPayment = {
  bookingId: string;
  bill: number;
  cents: number;
  method: Method;
  who: string;
  stripePayment?: string | null;
  lkr?: number;
  rate?: number;
};

/** The statement that writes a payment down, if `when` holds. */
export const paymentRow = (db: Db, p: NewPayment, when: SQL, now: Date) =>
  db.insert(payments).select(sql`select null, ${p.bookingId}, ${p.bill}, ${businessDay(todayInSriLanka(now))},
    ${now.getTime()}, ${p.who}, ${p.method}, ${p.cents}, ${p.stripePayment ?? null},
    ${p.lkr ?? null}, ${p.rate || null} where ${when}`);

export type NewCharge = Pick<Charge, "bookingId" | "bill" | "kind" | "what" | "cents" | "who">;

/** The statement that puts a line on a bill, if `when` holds. */
export const chargeRow = (db: Db, c: NewCharge, when: SQL, now: Date) =>
  db.insert(charges).select(
    sql`select null, ${c.bookingId}, ${c.bill}, ${businessDay(todayInSriLanka(now))}, ${now.getTime()},
      ${c.who}, ${c.kind}, ${c.what}, ${c.cents}, null, null, null, null, null where ${when}`,
  );

// ---------------------------------------------------------------- writing

/** Puts something on a bill. False if the bill is locked, or a discount is more than its total. */
export async function addCharge(db: Db, c: NewCharge, now = new Date()): Promise<boolean> {
  const [added] = await db.batch([
    chargeRow(
      db,
      c,
      sql`${running(c.bookingId)} and ${isUnlocked(c.bookingId, c.bill)}
        and ${billTotal(c.bookingId, c.bill)} + ${c.cents} >= 0`,
      now,
    ).returning({ id: charges.id }),
    addUp(db, c.bookingId),
  ]);
  return added.length > 0;
}

/** Takes a line off again, once, also the parts of it on other bills. Both lines stay visible to staff. */
export async function takeOff(
  db: Db,
  line: Pick<Charge, "id" | "bookingId" | "bill">,
  who: string,
  now = new Date(),
): Promise<boolean> {
  const [added] = await db.batch([
    db
      .insert(charges)
      .select(
        sql`select null, booking_id, bill, ${businessDay(todayInSriLanka(now))}, ${now.getTime()},
          ${who}, kind, what, -cents, id, null, -lkr, part_of_id, null from ${charges} as o
          where o.booking_id = ${line.bookingId} and o.takes_off_id is null
          and ((o.id = ${line.id} and o.bill = ${line.bill} and o.kind <> 'share') or o.part_of_id = ${line.id})
          and ${running(line.bookingId)} and ${isUnlocked(line.bookingId, line.bill)}`,
      )
      .onConflictDoNothing()
      .returning({ id: charges.id }),
    addUp(db, line.bookingId),
  ]);
  return added.length > 0;
}

/** Moves part of one bill to another one of the same booking. */
export async function shareBill(
  db: Db,
  s: { bookingId: string; from: number; to: number; cents: number; what: string; who: string },
  now = new Date(),
): Promise<boolean> {
  if (s.from === s.to || s.cents <= 0) return false;
  const line = (bill: number, cents: number) => sql`
    select null, ${s.bookingId}, ${bill}, ${businessDay(todayInSriLanka(now))}, ${now.getTime()},
      ${s.who}, 'share', ${s.what}, ${cents}, null, null, null, null, null
    where ${running(s.bookingId)} and ${isUnlocked(s.bookingId, s.from)}
      and ${isUnlocked(s.bookingId, s.to)} and ${billTotal(s.bookingId, s.from)} >= ${s.cents}`;
  const added = await db
    .insert(charges)
    .select(sql`${line(s.from, -s.cents)} union all ${line(s.to, s.cents)}`)
    .returning({ id: charges.id });
  return added.length === 2;
}

/**
 * Writes down money we took, or gave back if it is less than nothing. Never more than is owed
 * either way, so a double click does nothing.
 */
export async function takePayment(db: Db, p: NewPayment, now = new Date()): Promise<boolean> {
  const after = sql`${billPaid(p.bookingId, p.bill)} + ${p.cents}`;
  const total = billTotal(p.bookingId, p.bill);
  const fits = p.cents > 0 ? sql`${after} <= ${total}` : sql`${after} >= ${total}`;
  const [added] = await db.batch([
    paymentRow(db, p, sql`${running(p.bookingId)} and ${fits}`, now).returning({ id: payments.id }),
    addUp(db, p.bookingId),
  ]);
  return added.length > 0;
}

/** Says who a bill is for. This is also how a second bill starts. */
export async function nameBill(db: Db, name: typeof billNames.$inferInsert): Promise<boolean> {
  const saved = await db
    .insert(billNames)
    .select(
      sql`select ${name.bookingId}, ${name.bill}, ${name.name}, ${name.address}, ${name.taxNumber}
        where ${running(name.bookingId)} and ${isUnlocked(name.bookingId, name.bill)}`,
    )
    .onConflictDoUpdate({
      target: [billNames.bookingId, billNames.bill],
      set: { name: name.name, address: name.address, taxNumber: name.taxNumber },
    })
    .returning({ bill: billNames.bill });
  return saved.length > 0;
}

// ---------------------------------------------------------------- reading

export type Bill = {
  number: number;
  name: string;
  address: string;
  taxNumber: string;
  /** The price of the room, on bill 1. */
  roomCents: number;
  charges: Charge[];
  payments: Payment[];
  totalCents: number;
  paidCents: number;
  owedCents: number;
  /** The invoice that locks it. */
  invoice: Invoice | null;
};

export async function readBills(db: Db, booking: Booking) {
  const [lines, paid, names, papers] = await db.batch([
    db.select().from(charges).where(eq(charges.bookingId, booking.id)).orderBy(asc(charges.id)),
    db.select().from(payments).where(eq(payments.bookingId, booking.id)).orderBy(asc(payments.id)),
    db.select().from(billNames).where(eq(billNames.bookingId, booking.id)),
    db.select().from(invoices).where(eq(invoices.bookingId, booking.id)).orderBy(asc(invoices.number)),
  ]);
  const credited = new Set(papers.map((p) => p.creditsNumber));
  const numbers = new Set([1, ...lines.map((l) => l.bill), ...paid.map((p) => p.bill), ...names.map((n) => n.bill)]);
  const bills = [...numbers]
    .sort((a, b) => a - b)
    .map((number): Bill => {
      const name = names.find((n) => n.bill === number);
      const own = lines.filter((l) => l.bill === number);
      const payed = paid.filter((p) => p.bill === number);
      const roomCents = number === 1 ? booking.totalCents : 0;
      const totalCents = own.reduce((sum, l) => sum + l.cents, roomCents);
      const paidCents = payed.reduce((sum, p) => sum + p.cents, 0);
      return {
        number,
        name: name?.name || booking.name,
        address: name?.address ?? "",
        taxNumber: name?.taxNumber ?? "",
        roomCents,
        charges: own,
        payments: payed,
        totalCents,
        paidCents,
        owedCents: totalCents - paidCents,
        invoice:
          papers.find((p) => p.bill === number && !p.creditsNumber && !credited.has(p.number)) ?? null,
      };
    });
  return { bills, papers };
}

export const readExtras = (db: Db) =>
  db.select().from(extras).where(eq(extras.active, true)).orderBy(asc(extras.kind), asc(extras.name));

// ---------------------------------------------------------------- invoices

/** What is printed. Amounts are in cents of the booking's currency. */
export type InvoiceContent = {
  company: Pick<HotelSettings, "company" | "address" | "phone" | "taxNumber">;
  /** False while the tax details are placeholders. */
  confirmed: boolean;
  name: string;
  address: string;
  taxNumber: string;
  reference: string;
  /** The day the stay ended. */
  suppliedOn: Day;
  lines: { what: string; cents: number }[];
  currency: string;
  totalCents: number;
  paidCents: number;
  methods: Method[];
  taxes: TaxParts;
  rates: { service: number; otherTax: number; vat: number };
  /** Rupees for one unit of the currency, or 0. */
  rupees: number;
  /** The total in cents of a rupee. Old invoices don't have it. */
  totalLkr?: number;
  /** For a credit note. */
  credits?: string;
  why?: string;
};

/** "27FEB_HOTEL_00012", as Sri Lanka's tax office wants it. The last part never repeats. */
const serial = (code: string, day: Day) =>
  sql`${`${day.slice(2, 4)}${formatDay(day, { month: "short" }).slice(0, 3).toUpperCase()}_${code}_`}
    || printf('%05d', coalesce(max(${invoices.number}), 0) + 1)`;

/** Null if the bill has an invoice already, or was changed in the meantime. */
export async function makeInvoice(
  db: Db,
  booking: Booking,
  bill: Bill,
  roomLine: string,
  settings: HotelSettings,
  who: string,
  now = new Date(),
): Promise<Invoice | null> {
  const day = todayInSriLanka(now);
  // A line that was taken off is of no interest to the guest.
  const gone = new Set(bill.charges.flatMap((c) => (c.takesOffId ? [c.id, c.takesOffId] : [])));
  const { service, otherTax, vat } = settings;
  const lkr = inRupees(bill, settings.rupees);
  const content: InvoiceContent = {
    company: {
      company: settings.company,
      address: settings.address,
      phone: settings.phone,
      taxNumber: settings.taxNumber,
    },
    confirmed: settings.confirmed,
    name: bill.name,
    address: bill.address,
    taxNumber: bill.taxNumber,
    reference: booking.reference,
    suppliedOn: leavesOn(booking) < day ? leavesOn(booking) : day,
    lines: [
      ...(bill.roomCents ? [{ what: roomLine, cents: bill.roomCents }] : []),
      ...bill.charges.filter((c) => !gone.has(c.id)).map(({ what, cents }) => ({ what, cents })),
    ],
    currency: booking.currency,
    totalCents: bill.totalCents,
    paidCents: bill.paidCents,
    methods: [...new Set(bill.payments.filter((p) => p.cents > 0).map((p) => p.method))],
    taxes: taxesInside(bill.totalCents, settings),
    rates: { service, otherTax, vat },
    rupees: lkr?.rate ?? 0,
    totalLkr: lkr?.total,
  };
  const [made] = await db
    .insert(invoices)
    .select(
      sql`select coalesce(max(${invoices.number}), 0) + 1, ${serial(settings.invoiceCode, day)},
        ${booking.id}, ${bill.number}, ${day}, ${now.getTime()}, ${who}, null, ${JSON.stringify(content)}
        from ${invoices}
        having ${running(booking.id)} and ${isUnlocked(booking.id, bill.number)}
          and ${billTotal(booking.id, bill.number)} = ${bill.totalCents}
          and ${billPaid(booking.id, bill.number)} = ${bill.paidCents}`,
    )
    .returning();
  return made ?? null;
}

/** Calls an invoice off with a credit note, which unlocks the bill. Null if that was done already. */
export async function creditInvoice(
  db: Db,
  invoice: Invoice,
  why: string,
  settings: HotelSettings,
  who: string,
  now = new Date(),
): Promise<Invoice | null> {
  if (invoice.creditsNumber) return null;
  const day = todayInSriLanka(now);
  const content = { ...(invoice.content as InvoiceContent), credits: invoice.serial, why };
  const [made] = await db
    .insert(invoices)
    .select(
      sql`select coalesce(max(${invoices.number}), 0) + 1, ${serial(settings.invoiceCode, day)},
        ${invoice.bookingId}, ${invoice.bill}, ${day}, ${now.getTime()}, ${who}, ${invoice.number},
        ${JSON.stringify(content)} from ${invoices}
        having not exists (select 1 from ${invoices} as c where c.credits_number = ${invoice.number})`,
    )
    .returning();
  return made ?? null;
}

export async function readInvoice(db: Db, number: number) {
  const [invoice] = await db.select().from(invoices).where(eq(invoices.number, number));
  if (!invoice) return null;
  const [credit] = await db.select().from(invoices).where(eq(invoices.creditsNumber, number));
  return { invoice, content: invoice.content as InvoiceContent, credit: credit ?? null };
}

/** Hotel bookings that are not cancelled and not settled, as a condition. */
export const isOwing = sql`${bookings.totalCents} + ${bookings.extrasCents} <> ${bookings.paidCents}`;
export const owedOf = (b: Pick<Booking, "totalCents" | "extrasCents" | "paidCents">) =>
  b.totalCents + b.extrasCents - b.paidCents;
