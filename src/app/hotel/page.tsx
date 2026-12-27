import type { Metadata } from "next";
import { HotelArches } from "@/components/pictures";
import { SignupForm } from "@/components/signup-form";
import { StaySwitch } from "@/components/stay-switch";

export const metadata: Metadata = {
  title: "The Hotel",
  description: "A boutique hotel with fourteen bedrooms, being built. Leave your email to hear when it opens.",
};

export default function HotelPage() {
  return (
    <main className="res in">
      <StaySwitch title="The hotel is being built" here="hotel" />
      <section className="soon">
        <div className="soon__row">
          <h2>Fourteen bedrooms, on their way</h2>
          <div>
            <p>
              Once the hotel opens you will choose your dates and room here, and pay us directly.
              Until then, leave your email and we will write when reservations begin.
            </p>
            <SignupForm />
          </div>
        </div>
        <HotelArches />
      </section>
    </main>
  );
}
