import { NightsCalendar } from "./nights-calendar";
import { ResultForm } from "./result-form";
import { changeNights } from "@/app/staff/actions";
import type { Day } from "@/lib/dates";
import type { Rates } from "@/lib/rates";
import type { StaffMember } from "@/lib/staff";
import type { readVillaNights } from "@/lib/villa";

type Taken = Awaited<ReturnType<typeof readVillaNights>>[number];

export const whyTaken = ({ kind, reserved, booking }: Taken) =>
  booking
    ? `Booked on the website, ${booking.reference}`
    : kind === "ours"
      ? "Blocked by us"
      : reserved
        ? "Reserved on Airbnb"
        : "Closed on Airbnb";

type Props = { who: StaffMember; today: Day; taken: Taken[]; rates: Rates; swipes?: boolean };

/** The villa's calendar. Simple mode shows it one month at a time. */
export const VillaNights = ({ who, today, taken, rates, swipes }: Props) => (
  <>
    <h2>Nights and prices</h2>
    <p>
      {swipes
        ? "Tap the first night, then the last. Swipe or use the arrows for other months."
        : "Click the first night, then the last. Guests can’t book blocked nights here or on Airbnb. Prices are for our website only."}
    </p>
    <p className="turns">
      <span className="key key--website">Our website</span>
      <span className="key key--airbnb">Airbnb</span>
      <span className="key key--ours">Blocked by us</span>
      <span className="key key--price">Own price</span>
    </p>
    <ResultForm action={changeNights} className="nights-form">
      <NightsCalendar
        today={today}
        rates={rates}
        swipes={swipes}
        canPrice={who.can.includes("villa-rates")}
        taken={taken.map((t) => ({
          startsOn: t.startsOn,
          endsOn: t.endsOn,
          kind: t.kind,
          why: whyTaken(t),
        }))}
      />
    </ResultForm>
  </>
);
