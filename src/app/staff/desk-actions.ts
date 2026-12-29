"use server";

import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Id, Money, no, yes, type Result } from "./forms";
import { readPaid } from "./payment";
import { requireStaff } from "./session";
import { getDb } from "@/db";
import { charges, extras } from "@/db/schema";
import {
  addCharge,
  creditInvoice,
  makeInvoice,
  nameBill,
  readBills,
  readInvoice,
  shareBill,
  takeOff,
  takePayment,
} from "@/lib/bills";
import { nameOf, refundCard } from "@/lib/bookings";
import { formatDay, todayInSriLanka } from "@/lib/dates";
import { checkIn, checkOut, readStay, undoDesk, type Person } from "@/lib/front-desk";
import { emailSettings, sendEmail } from "@/lib/email";
import { HotelSettings, readSettings, saveSettings } from "@/lib/hotel-settings";
import { invoiceEmail } from "@/lib/invoice-email";
import { readRoomsToday } from "@/lib/housekeeping";
import { getServices } from "@/lib/offer";
import { money, stayLength } from "@/lib/rates";
import { log } from "@/lib/staff";

/** What the front desk does with a booking, its bills and its invoices. */

const text = (max: number) => z.string().trim().max(max).default("");
const Name = text(120).pipe(z.string().min(1));
const Bill = z.coerce.number().int().min(1).max(20);
const Kind = z.enum(["food", "drinks", "tours", "transport", "laundry", "other"]);
const LOCKED = "Nothing was changed. That bill has an invoice, so cancel the invoice first.";

/** The booking a form is about, only if it is a hotel booking. */
const stayOf = (form: FormData) => readStay(getDb(), String(form.get("id") ?? ""));
const GONE = "That booking no longer exists.";

// ---------------------------------------------------------------- arriving and leaving

const MOST_PEOPLE = 12;

export async function checkGuestIn(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("check-in");
  const stay = await stayOf(form);
  if (!stay) return no(GONE);
  const people: Person[] = [];
  for (let i = 0; i < MOST_PEOPLE; i++) {
    const field = (name: string) => form.get(`${name}-${i}`) ?? "";
    const person = z
      .object({
        name: text(120),
        nationality: text(80),
        passport: text(40),
        bornOn: z.literal("").or(z.iso.date()),
        address: text(300),
      })
      .safeParse({
        name: field("name"),
        nationality: field("nationality"),
        passport: field("passport"),
        bornOn: field("bornOn"),
        address: field("address"),
      });
    if (!person.success) return no(`Please check the details of guest ${i + 1}.`);
    if (person.data.name) people.push(person.data);
  }
  if (people.length === 0) return no("Please enter at least one guest’s name.");

  const db = getDb();
  const today = todayInSriLanka();
  const { booking, room } = stay;
  if (!booking.arrivedAt && form.get("anyway") !== "on") {
    const now = (await readRoomsToday(db, today)).find((r) => r.room.id === room?.id);
    if (now?.hasGuest) return no(`The guest before is still in ${now.room.name}. Check them out first.`);
    if (now?.cleaning === "dirty") {
      return no(`${now.room.name} is not clean yet. Tick “Check in anyway” if that is fine.`);
    }
  }
  if (!(await checkIn(db, booking.id, people, today))) {
    return no("This guest can only check in from the day they arrive until the day they leave.");
  }
  // The log keeps no names, so a guest can be forgotten completely.
  await log(db, who, `${booking.arrivedAt ? "Changed who stays with" : "Checked in"} ${booking.reference}`);
  return yes(booking.arrivedAt ? "Saved." : `Checked in to ${room?.name}.`);
}

export async function checkGuestOut(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("check-in");
  const stay = await stayOf(form);
  if (!stay) return no(GONE);
  const letOwe = who.can.includes("leave-owing") && form.get("owe") === "on";
  const db = getDb();
  // All bills together can be even while one is not.
  const { bills } = await readBills(db, stay.booking);
  if (!letOwe && bills.some((b) => b.owedCents !== 0)) {
    return no("There is a bill that is not settled yet.");
  }
  if (!(await checkOut(db, stay.booking.id, todayInSriLanka(), letOwe))) {
    return no("That didn’t work. Is everything paid?");
  }
  await log(db, who, `Checked out ${stay.booking.reference}${letOwe ? ", with a bill still open" : ""}`);
  return yes("Checked out. Housekeeping sees that the room needs cleaning.");
}

export async function undoLast(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("check-in");
  const stay = await stayOf(form);
  if (!stay) return no(GONE);
  const db = getDb();
  const undone = await undoDesk(db, stay.booking.id, todayInSriLanka());
  if (!undone) return no("It is too late to undo that.");
  await log(db, who, `Undid the check-${undone} of ${stay.booking.reference}`);
  return yes(undone === "in" ? "The guest is not checked in any more." : "The guest is still here.");
}

// ---------------------------------------------------------------- what is on a bill

export async function addExtra(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("bills");
  const stay = await stayOf(form);
  if (!stay) return no(GONE);
  const fields = Object.fromEntries(form);
  const input = z
    .object({ bill: Bill, count: z.coerce.number().int().min(1).max(99) })
    .safeParse(fields);
  if (!input.success) return no("Please check how many.");
  const { bill, count } = input.data;
  const db = getDb();

  let item: { name: string; kind: z.infer<typeof Kind>; cents: number };
  if (fields.extra !== undefined) {
    const [found] = await db
      .select()
      .from(extras)
      .where(and(eq(extras.id, Number(fields.extra)), eq(extras.active, true)));
    if (!found) return no("Please choose something from the list.");
    item = found;
  } else {
    const own = z
      .object({ name: Name, kind: Kind, cents: Money.refine((cents) => cents > 0) })
      .safeParse(fields);
    if (!own.success) return no("Please enter what it is and its price.");
    item = own.data;
  }
  const { booking } = stay;
  const what = count > 1 ? `${item.name} × ${count}` : item.name;
  const cents = item.cents * count;
  const line = { bookingId: booking.id, bill, kind: item.kind, what, cents, who: who.name };
  if (!(await addCharge(db, line))) return no(LOCKED);
  await log(db, who, `Added ${what}, ${money(cents, booking.currency)}, to ${booking.reference}`);
  return yes(`Added ${what}.`);
}

export async function giveDiscount(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("bill-discounts");
  const stay = await stayOf(form);
  if (!stay) return no(GONE);
  const input = z
    .object({ bill: Bill, what: Name, cents: Money.refine((cents) => cents > 0) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please enter the amount and what it is for.");
  const { bill, what, cents } = input.data;
  const { booking } = stay;
  const db = getDb();
  const line = { bookingId: booking.id, bill, kind: "discount" as const, what, cents: -cents };
  if (!(await addCharge(db, { ...line, who: who.name }))) {
    return no("Nothing was changed. The discount is more than the bill, or the bill has an invoice.");
  }
  await log(db, who, `Gave ${booking.reference} a discount of ${money(cents, booking.currency)}: ${what}`);
  return yes("Saved.");
}

export async function removeLine(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("bills");
  const stay = await stayOf(form);
  const line = Id.safeParse(form.get("line"));
  if (!stay || !line.success) return no(GONE);
  const db = getDb();
  const [found] = await db
    .select()
    .from(charges)
    .where(and(eq(charges.id, line.data), eq(charges.bookingId, stay.booking.id)));
  if (!found || !(await takeOff(db, found, who.name))) return no(LOCKED);
  const { reference, currency } = stay.booking;
  await log(db, who, `Took ${found.what}, ${money(found.cents, currency)}, off ${reference}`);
  return yes(`Took off ${found.what}.`);
}

export async function splitBill(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("bills");
  const stay = await stayOf(form);
  if (!stay) return no(GONE);
  const input = z
    .object({ from: Bill, to: Bill, cents: Money, what: text(120) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the amount.");
  const { from, to, cents, what } = input.data;
  if (from === to) return no("Please choose two different bills.");
  const { booking } = stay;
  const db = getDb();
  const share = { from, to, cents, what: what || `Part of bill ${from}`, who: who.name };
  if (!(await shareBill(db, { bookingId: booking.id, ...share }))) {
    return no(`Nothing was moved. Bill ${from} is less than that, or one of the two has an invoice.`);
  }
  const sum = money(cents, booking.currency);
  await log(db, who, `Moved ${sum} from bill ${from} to bill ${to} of ${booking.reference}`);
  return yes(`Moved ${sum} to bill ${to}.`);
}

export async function saveBillName(_: Result, form: FormData): Promise<Result> {
  await requireStaff("bills");
  const stay = await stayOf(form);
  if (!stay) return no(GONE);
  const input = z
    .object({ bill: Bill, name: Name, address: text(300), taxNumber: text(30) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please enter a name.");
  if (!(await nameBill(getDb(), { bookingId: stay.booking.id, ...input.data }))) return no(LOCKED);
  return yes("Saved.");
}

// ---------------------------------------------------------------- money

export async function recordPayment(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("payments");
  const input = z
    .object({ bill: Bill, method: z.enum(["card machine", "stripe"]).default("card machine") })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the amount.");
  const stay = await stayOf(form);
  if (!stay) return no(GONE);
  const { method } = input.data;
  const { booking } = stay;
  const db = getDb();
  const [{ bills }, { rupees }] = await Promise.all([readBills(db, booking), readSettings(db)]);
  const bill = bills.find((b) => b.number === input.data.bill);
  if (!bill) return no("That bill no longer exists.");
  const paid = readPaid(form, bill, rupees, booking.currency);
  if ("error" in paid) return no(paid.error);
  let { cents, sum } = paid;
  let stripePayment: string | null = null;

  if (method === "stripe") {
    // Money only comes in through Stripe on the website. Going back, Stripe has to send it.
    if (cents > 0 || !who.can.includes("hotel-refunds")) {
      return no("Your login can’t refund a card.");
    }
    stripePayment = booking.stripePayment;
    const services = getServices(db);
    if (!services || !stripePayment || bill.number !== 1) {
      return no("This was not paid on the website.");
    }
    try {
      const key = `refund-${booking.id}-${booking.paidCents}`;
      cents = -(await refundCard(services, stripePayment, -cents, key));
    } catch (error) {
      console.error("Refund failed:", nameOf(error));
      return no("Stripe didn’t accept the refund. Check it in Stripe.");
    }
    if (cents === 0) {
      return no("Nothing is left of the card payment. Give it back on the card machine.");
    }
    sum = money(-cents, booking.currency);
  }

  const inLkr = method === "stripe" ? {} : { lkr: paid.lkr, rate: rupees };
  const payment = { bookingId: booking.id, bill: bill.number, cents, method, who: who.name };
  if (!(await takePayment(db, { ...payment, ...inLkr, stripePayment }))) {
    return no("The bill has just changed. Please look at it again.");
  }
  await log(
    db,
    who,
    `${cents > 0 ? "Took" : "Gave back"} ${sum} for ${booking.reference}, by ${method}`,
  );
  return yes(`Saved. ${sum} ${cents > 0 ? "received" : "given back"}.`);
}

// ---------------------------------------------------------------- invoices

export async function issueInvoice(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("invoices");
  const stay = await stayOf(form);
  if (!stay) return no(GONE);
  const number = Bill.safeParse(form.get("bill"));
  if (!number.success) return no("There is nothing on that bill.");
  const db = getDb();
  const [settings, { bills }] = await Promise.all([readSettings(db), readBills(db, stay.booking)]);
  if (settings.confirmed && !settings.rupees) {
    return no("A tax invoice needs the amounts in rupees, so a manager has to enter the exchange rate in Settings.");
  }
  const bill = bills.find((b) => b.number === number.data);
  if (!bill || bill.totalCents <= 0) return no("There is nothing on that bill.");
  const { booking, room, type } = stay;
  const day = (d: string) => formatDay(d, { day: "numeric", month: "short", year: "numeric" });
  const line = `${room?.name ?? type.name}, ${stayLength(booking)}, ${booking.sameDay ? day(booking.startsOn) : `${day(booking.startsOn)} to ${day(booking.endsOn)}`}`;
  const made = await makeInvoice(db, booking, bill, line, settings, who.name);
  if (!made) return no("The bill has just changed. Please look at it again.");
  await log(db, who, `Made invoice ${made.serial} for ${booking.reference}`);
  redirect(`/staff/bookings/${booking.id}/invoice/${made.number}`);
}

export async function cancelInvoice(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("invoices");
  const input = z.object({ number: Id, why: Name }).safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please write why.");
  const db = getDb();
  const found = await readInvoice(db, input.data.number);
  const made =
    found && (await creditInvoice(db, found.invoice, input.data.why, await readSettings(db), who.name));
  if (!made) return no("That invoice is cancelled already.");
  await log(db, who, `Cancelled invoice ${found.invoice.serial} with ${made.serial}: ${input.data.why}`);
  return yes(`Cancelled with credit note ${made.serial}. The bill can be changed again.`);
}

// ---------------------------------------------------------------- settings

/** Emails an invoice to the guest, as often as they ask. */
export async function sendInvoice(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("invoices");
  const input = z
    .object({ number: z.coerce.number().int().positive(), to: z.string().trim().pipe(z.email()) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the email address.");
  const settings = emailSettings();
  if (!settings) return no("Resend isn’t set up yet, so no emails can go out.");
  const db = getDb();
  const found = await readInvoice(db, input.data.number);
  if (!found) return no("That invoice doesn’t exist.");
  const { serial } = found.invoice;
  const error = await sendEmail(
    settings,
    invoiceEmail(serial, found.content, input.data.to),
    `invoice-${serial}-${crypto.randomUUID()}`,
  );
  if (error) return no(`It did not go out. Resend said: ${error}`);
  await log(db, who, `Emailed ${serial}`);
  return yes("It’s on its way.");
}

export async function saveInvoiceSettings(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("settings");
  const number = z.coerce.number();
  const input = z
    .object({
      company: Name,
      address: text(300),
      phone: text(40),
      taxNumber: text(20),
      service: number,
      otherTax: number,
      vat: number,
      invoiceCode: z.string().trim().toUpperCase(),
      keepPassportDays: number,
      outagePerson: text(120),
      confirmed: z
        .literal("on")
        .optional()
        .transform((value) => value === "on"),
    })
    .safeParse(Object.fromEntries(form));
  const settings = input.success ? HotelSettings.partial().safeParse(input.data) : null;
  if (!settings?.success) {
    return no("Please check the percentages, and use only letters and digits in the invoice code.");
  }
  const { confirmed, taxNumber, address } = settings.data;
  if (confirmed && (!taxNumber || !address)) {
    return no("A tax invoice needs our address and tax number.");
  }
  const db = getDb();
  await saveSettings(db, settings.data);
  const { service, otherTax, vat } = settings.data;
  await log(
    db,
    who,
    `Saved the invoice settings: service ${service}%, other tax ${otherTax}%, VAT ${vat}%, ${confirmed ? "confirmed" : "not confirmed"}`,
  );
  return yes("Saved. New invoices use this. Old ones stay as they are.");
}

export async function saveRate(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("settings");
  // Nobody means 3 or 30000 rupees for a dollar.
  const rate = z.coerce.number().min(50).max(2000).safeParse(form.get("rupees"));
  if (!rate.success) return no("Please check the rate. It is the rupees for one dollar, such as 300.");
  const db = getDb();
  await saveSettings(db, { rupees: rate.data });
  await log(db, who, `Set the exchange rate to ${rate.data} rupees for one dollar`);
  return yes("Saved. Bills that are paid already keep their old rate.");
}

export async function saveExtra(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("settings");
  const db = getDb();
  const id = Id.safeParse(form.get("id"));
  if (id.success && form.get("do") === "remove") {
    await db.update(extras).set({ active: false }).where(eq(extras.id, id.data));
    await log(db, who, "Took an extra off the list");
    return yes("Removed. Bills that have it stay as they are.");
  }
  const input = z
    .object({ name: Name, kind: Kind, cents: Money.refine((cents) => cents > 0) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please check the name and the price.");
  if (id.success) await db.update(extras).set(input.data).where(eq(extras.id, id.data));
  else await db.insert(extras).values(input.data);
  const price = (input.data.cents / 100).toFixed(2);
  await log(db, who, `${id.success ? "Changed" : "Added"} the extra ${input.data.name}, ${price}`);
  return yes("Saved.");
}
