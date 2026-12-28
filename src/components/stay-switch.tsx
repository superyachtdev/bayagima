import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { todayInSriLanka } from "@/lib/dates";
import { getHotelOffer } from "@/lib/offer";

/** The heading of the two booking pages, with a way across to the other one. */
export function StaySwitch({ title, here }: { title: string; here: "villa" | "hotel" }) {
  return (
    <div className="res__top">
      <h1>{title}</h1>
      <nav className="which" aria-label="Where to stay">
        <Link href="/reserve" aria-current={here === "villa" ? "page" : undefined}>
          The Villa
        </Link>
        <Suspense fallback={<HotelLink open={false} here={here} />}>
          <OpenHotelLink here={here} />
        </Suspense>
      </nav>
    </div>
  );
}

type LinkProps = { open: boolean; here: "villa" | "hotel" };

function HotelLink({ open, here }: LinkProps) {
  return (
    <Link
      href={open ? "/reserve/hotel" : "/hotel"}
      aria-current={here === "hotel" ? "page" : undefined}
    >
      {open ? "The Hotel" : "The Hotel, opening later"}
    </Link>
  );
}

async function OpenHotelLink({ here }: Omit<LinkProps, "open">) {
  await connection();
  return <HotelLink open={(await getHotelOffer(todayInSriLanka())) !== null} here={here} />;
}
