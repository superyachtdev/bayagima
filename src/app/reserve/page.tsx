import type { Metadata } from "next";
import Image from "next/image";
import { connection } from "next/server";
import { Suspense } from "react";
import { DatePicker } from "@/components/date-picker";
import { StaySwitch } from "@/components/stay-switch";
import { getVillaAvailability } from "@/lib/availability";
import { todayInSriLanka } from "@/lib/dates";
import pool from "@/photos/pool-framed-by-pavilion.webp";

export const metadata: Metadata = {
  title: "Choose your dates",
  description: "See which nights are free at the villa in Ahangama, and book them on Airbnb.",
};

export default function ReservePage() {
  return (
    <main className="res in">
      <StaySwitch title="Choose your dates" here="villa" />
      <Suspense
        fallback={
          <p className="desk--wait" role="status">
            Opening the calendar…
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
  const availability = await getVillaAvailability();
  return (
    <DatePicker today={todayInSriLanka()} availability={availability}>
      <Image src={pool} alt="" className="slip__pic" sizes="(max-width: 1100px) 100vw, 380px" />
    </DatePicker>
  );
}
