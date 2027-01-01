import { NightsCalendar } from "./nights-calendar";
import { ResultForm } from "./result-form";
import { changeNights } from "@/app/staff/actions";
import { W } from "@/components/simple/words";
import type { Day } from "@/lib/dates";
import type { Rates } from "@/lib/rates";
import type { StaffMember } from "@/lib/staff";
import type { readVillaNights } from "@/lib/villa";

type Taken = Awaited<ReturnType<typeof readVillaNights>>[number];

export const whyTaken = ({ kind, reserved, booking }: Taken) =>
  booking
    ? W.takenWebsite(booking.reference)
    : kind === "ours"
      ? W.byUs
      : reserved
        ? W.takenAirbnb
        : W.closedAirbnb;

type Props = { who: StaffMember; today: Day; taken: Taken[]; rates: Rates; swipes?: boolean };

/** The villa's calendar. Simple mode shows it one month at a time. */
export const VillaNights = ({ who, today, taken, rates, swipes }: Props) => (
  <>
    <h2>{W.nightsTitle}</h2>
    <p>
      {swipes
        ? W.nightsHelp
        : "Click the first night, then the last. Guests can’t book blocked nights here or on Airbnb. Prices are for our website only."}
    </p>
    <p className="turns">
      <span className="key key--website">{W.ourWebsite}</span>
      <span className="key key--airbnb">Airbnb</span>
      <span className="key key--ours">{W.byUs}</span>
      <span className="key key--price">{W.ownPrice}</span>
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
