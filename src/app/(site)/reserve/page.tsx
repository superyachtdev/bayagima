import type { Metadata } from "next";
import Image from "next/image";
import { connection } from "next/server";
import { Suspense } from "react";
import { CountVisit } from "@/components/count-visit";
import { DatePicker } from "@/components/date-picker";
import { StaySwitch } from "@/components/stay-switch";
import { getVillaAvailability } from "@/lib/availability";
import { sendBookingEmails } from "@/lib/booking-emails";
import { getVillaOffer } from "@/lib/offer";
import { todayInSriLanka } from "@/lib/dates";
import pool from "@/photos/pool-framed-by-pavilion.webp";

export const metadata: Metadata = {
  title: "Check availability",
  description: "See which nights are free at the villa in Ahangama, then book your stay.",
};

export default function ReservePage() {
  return (
    <main className="res in">
      <StaySwitch title="Choose your dates" here="villa" />
      <CountVisit stay="villa" step="opened" />
      <Suspense
        fallback={
          <p className="desk--wait" role="status">
            Loading the calendar…
          </p>
        }
      >
        <VillaCalendar />
      </Suspense>
    </main>
  );
}

async function VillaCalendar() {
  await connection();
  const offer = await getVillaOffer();
  // Emails that did not go out earlier get another chance here.
  if (offer) await sendBookingEmails();
  const availability = await getVillaAvailability();
  return (
    <DatePicker today={todayInSriLanka()} availability={availability} offer={offer}>
      <Image src={pool} alt="" className="slip__pic" sizes="(max-width: 1100px) 100vw, 380px" />
    </DatePicker>
  );
}
