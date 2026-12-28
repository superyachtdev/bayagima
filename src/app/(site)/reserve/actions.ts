"use server";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { letGo, nameOf, readBooking, startBooking, Stay } from "@/lib/bookings";
import { getServices } from "@/lib/offer";
import { withinLimit } from "@/lib/limits";

export type BookState = {
  problem?: "form" | "closed" | "dates" | "taken" | "price" | "unsure" | "failed" | "busy";
  /** What the guest typed, so nothing is lost when something goes wrong. */
  typed: Record<"name" | "email" | "phone" | "note", string>;
};

/** Remembers this browser's unpaid booking, so choosing again does not collide with it. */
const HOLD = "hold";

const pageOf = (id: string) => `/reserve/booking/${id}`;

export async function book(_: BookState, form: FormData): Promise<BookState> {
  const field = (name: string) => String(form.get(name) ?? "");
  const typed = {
    name: field("name"),
    email: field("email"),
    phone: field("phone"),
    note: field("note"),
  };
  // People never see this field. Bots fill it in.
  if (field("website")) return { problem: "failed", typed };

  const stay = Stay.safeParse(Object.fromEntries(form));
  if (!stay.success || !field("agree")) return { problem: "form", typed };

  let next: string;
  try {
    const { BOOKING_LIMIT } = getCloudflareContext().env;
    if (!(await withinLimit(BOOKING_LIMIT))) return { problem: "busy", typed };
    const services = getServices();
    if (!services) return { problem: "closed", typed };

    const jar = await cookies();
    const earlier = jar.get(HOLD)?.value;
    if (earlier) {
      await letGo(services, earlier);
      jar.delete(HOLD);
    }
    const started = await startBooking(services, stay.data, await siteUrl());
    if (!started.ok) return { problem: started.reason, typed };
    jar.set(HOLD, started.id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/reserve",
      maxAge: 60 * 60,
    });
    next = started.payUrl;
  } catch (error) {
    console.error("Booking failed:", nameOf(error));
    return { problem: "failed", typed };
  }
  redirect(next);
}

/** Back to Stripe's page for a booking that is still waiting for payment. */
export async function pay(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const services = getServices();
  const booking = services && (await readBooking(services.db, id));
  let next = pageOf(id);
  if (booking?.status === "held" && booking.stripeSession) {
    const session = await services!.stripe.checkout.sessions.retrieve(booking.stripeSession);
    next = session.url ?? next;
  }
  redirect(next);
}

export async function chooseOtherDates(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  const services = getServices();
  if (services) {
    await letGo(services, id);
    // They may have paid in another tab. Then the booking stands.
    if ((await readBooking(services.db, id))?.status === "confirmed") redirect(pageOf(id));
  }
  redirect("/reserve");
}

async function siteUrl(): Promise<string> {
  if (process.env.SITE_URL) return process.env.SITE_URL;
  const sent = await headers();
  return `${sent.get("x-forwarded-proto") ?? "https"}://${sent.get("host")}`;
}
