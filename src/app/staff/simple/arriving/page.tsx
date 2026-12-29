import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { longDay, Stays } from "@/components/simple/stays";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { readDay } from "@/lib/front-desk";

export const metadata: Metadata = { title: "Guest arriving" };

export default async function ArrivingPage() {
  const who = await requireStaff("check-in");
  const today = todayInSriLanka();
  const { arriving, missing } = await readDay(getDb(), today);
  const stays = [...arriving.filter((s) => !s.booking.arrivedAt), ...missing];
  return (
    <EasyPage
      who={who}
      title={W.whoArrives}
      about={stays.length > 0 ? W.tapName : W.nobodyArrives}
      back="/staff/simple"
    >
      <Stays
        stays={stays}
        at="/staff/simple/arriving"
        late={(s) => s.booking.startsOn < today && W.lateSince(longDay(s.booking.startsOn))}
      />
      <p>
        {W.notOnList}{" "}
        <Link href="/staff/bookings" prefetch={false}>
          {W.findBooking}
        </Link>
      </p>
    </EasyPage>
  );
}
