import type { Metadata } from "next";
import { HotelArches } from "@/components/pictures";
import { SignupForm } from "@/components/signup-form";
import { StaySwitch } from "@/components/stay-switch";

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
            <p>
              When it opens, you’ll be able to book a room here, directly with us. Leave your email
              and we’ll let you know.
            </p>
            <SignupForm />
          </div>
        </div>
        <HotelArches />
      </section>
    </main>
  );
}
