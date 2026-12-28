import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { HotelArches } from "@/components/pictures";
import { SignupForm } from "@/components/signup-form";
import { StaySwitch } from "@/components/stay-switch";
import { formatDay, todayInSriLanka } from "@/lib/dates";
import { getHotelOffer } from "@/lib/offer";

export const metadata: Metadata = {
  title: "The Hotel",
  description: "We’re building a boutique hotel with 14 bedrooms. Leave your email and we’ll let you know when it opens.",
};

export default function HotelPage() {
  return (
    <main className="res in">
      <StaySwitch title="The hotel" here="hotel" />
      <section className="soon">
        <div className="soon__row">
          <h2>We’re building a boutique hotel with 14 bedrooms</h2>
          <div>
            <Suspense fallback={<SignUp />}>
              <BookOrSignUp />
            </Suspense>
          </div>
        </div>
        <HotelArches />
      </section>
    </main>
  );
}

async function BookOrSignUp() {
  await connection();
  const offer = await getHotelOffer(todayInSriLanka());
  if (!offer) return <SignUp />;
  const opening = formatDay(offer.opensOn, { day: "numeric", month: "long", year: "numeric" });
  return (
    <>
      <p>
        {offer.opensOn > todayInSriLanka()
          ? `We open on ${opening}. You can book your room now, directly with us.`
          : "You can book your room here, directly with us."}
      </p>
      <p>
        <Link href="/reserve/hotel" className="go">
          Choose your dates
        </Link>
      </p>
    </>
  );
}

function SignUp() {
  return (
    <>
      <p>
        When it opens, you’ll be able to book a room here, directly with us. Leave your email and
        we’ll let you know.
      </p>
      <SignupForm />
    </>
  );
}
