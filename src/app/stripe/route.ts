import { sendBookingEmails } from "@/lib/booking-emails";
import { nameOf, readBooking, settle } from "@/lib/bookings";
import type Stripe from "stripe";
import { saveDispute } from "@/lib/disputes";
import { settleLater } from "@/lib/later-payments";
import { getServices } from "@/lib/offer";
import { readStripeEvent } from "@/lib/stripe";

/** Stripe reports payments here. It tries again for days when the answer is an error. */
export async function POST(request: Request) {
  const services = getServices();
  if (!services) return new Response("Stripe is not set up", { status: 503 });

  let event;
  try {
    event = await readStripeEvent(
      services.stripe,
      await request.text(),
      request.headers.get("stripe-signature") ?? "",
    );
  } catch {
    return new Response("Not from Stripe", { status: 400 });
  }

  if (event.type.startsWith("charge.dispute.")) {
    try {
      await saveDispute(services.db, event.data.object as Stripe.Dispute);
    } catch (error) {
      console.error("Could not save a dispute:", nameOf(error));
      return new Response("Try again later", { status: 500 });
    }
    return new Response("Thank you");
  }

  // Whatever the news is, settle looks up the current state itself. Other payments on the same
  // Stripe account have no booking here.
  const { metadata } = event.data.object as { metadata?: Record<string, string> | null };
  const id = metadata?.booking;
  try {
    if (metadata?.later) {
      await settleLater(services, metadata.later);
    } else if (id && (await readBooking(services.db, id))) {
      await settle(services, id);
      await sendBookingEmails(services.db);
    }
  } catch (error) {
    console.error("Could not settle a booking:", nameOf(error));
    return new Response("Try again later", { status: 500 });
  }
  return new Response("Thank you");
}
