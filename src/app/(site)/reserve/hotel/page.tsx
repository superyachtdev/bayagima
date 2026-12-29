import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { BookingForm } from "@/components/booking-form";
import { HotelDates } from "@/components/hotel-dates";
import { StaySwitch } from "@/components/stay-switch";
import { getDb } from "@/db";
import { describeStay, LONGEST_STAY } from "@/lib/bookings";
import { addDays, nightsBetween, todayInSriLanka, type Day } from "@/lib/dates";
import { freeUnitsByType, HOTEL } from "@/lib/hotel";
import { getHotelOffer, type HotelOffer } from "@/lib/offer";
import { readOffer, type Offer as Discount } from "@/lib/offers";
import { countNights, money, quote } from "@/lib/rates";

export const metadata: Metadata = {
  title: "Book a room",
  description: "Choose your dates and book a room at our hotel in Ahangama, directly with us.",
};

export default function HotelReservePage({ searchParams }: PageProps<"/reserve/hotel">) {
  return (
    <main className="res in">
      <StaySwitch title="Choose your dates" here="hotel" />
      <Suspense
        fallback={
          <p className="desk--wait" role="status">
            Loading the calendar…
          </p>
        }
      >
        <HotelBooking searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

type Search = PageProps<"/reserve/hotel">["searchParams"];
type Stay = { arrive: Day; leave: Day; adults: number; childCount: number };

/** Everything chosen so far is in the address, so going back and sharing a link both work. */
async function HotelBooking({ searchParams }: { searchParams: Search }) {
  const query = await searchParams;
  const today = todayInSriLanka();
  const offer = await getHotelOffer(today);
  if (!offer) redirect("/hotel");

  const day = z.iso.date().nullable().catch(null);
  const guests = (min: number, usual: number) =>
    z.coerce.number().int().min(min).max(12).catch(usual);
  const arrive = day.parse(query.arrive ?? null);
  const leave = day.parse(query.leave ?? null);
  const adults = guests(1, 2).parse(query.adults);
  const childCount = guests(0, 0).parse(query.children);
  const roomId = z.string().nullable().catch(null).parse(query.room ?? null);

  const code = z.string().max(40).catch("").parse(query.offer ?? "");
  const discount = await readOffer(getDb(), HOTEL, code, today);

  const soonest = addDays(today, Math.min(...offer.types.map((t) => t.room.noticeDays)));
  const firstArrival = soonest < offer.opensOn ? offer.opensOn : soonest;
  const nights = arrive && leave ? nightsBetween(arrive, leave) : 0;
  const ready = arrive && leave && arrive >= firstArrival && nights > 0 && nights <= LONGEST_STAY;
  const stay = ready ? { arrive, leave, adults, childCount } : null;

  return (
    <>
      <HotelDates
        key={`${arrive}${leave}${adults}${childCount}${code}`}
        today={today}
        firstArrival={firstArrival}
        full={offer.full}
        maxGuests={Math.max(...offer.types.map((t) => t.room.maxGuests))}
        chosen={{
          arrive: stay && arrive,
          leave: stay && leave,
          adults,
          childCount,
        }}
        code={code}
      />
      {code && (
        <p className="note" role="status">
          {discount
            ? `With the code ${discount.code} you get ${discount.percent}% off the room.`
            : "That discount code is not right, or it has ended."}
        </p>
      )}
      {stay && (
        <Rooms stay={stay} offer={offer} today={today} roomId={roomId} discount={discount} />
      )}
    </>
  );
}

type RoomsProps = { stay: Stay; offer: HotelOffer; today: Day; roomId: string | null; discount: Discount | null };

async function Rooms({ stay, offer, today, roomId, discount }: RoomsProps) {
  const { arrive, leave, adults, childCount } = stay;
  const free = await freeUnitsByType(
    getDb(),
    offer.types.map((t) => t.room.id),
    arrive,
    leave,
  );
  const choices = offer.types.map(({ room, offer: roomOffer }) => {
    const price = quote(roomOffer.rates, arrive, leave, { offerPercent: discount?.percent, today });
    let whyNot: string | null = null;
    if (adults + childCount > room.maxGuests) {
      whyNot = `Sleeps ${room.maxGuests} at most.`;
    } else if (price.nights < price.minNights) {
      whyNot = `The shortest stay on these dates is ${countNights(price.minNights)}.`;
    } else if (arrive < addDays(today, room.noticeDays)) {
      whyNot = `Please book at least ${room.noticeDays} days ahead.`;
    } else if (!free.get(room.id)?.length) {
      whyNot = "Booked on these dates.";
    }
    return { room, offer: roomOffer, price, whyNot };
  });
  const wanted = choices.find((c) => c.room.id === roomId);
  const chosen = wanted?.whyNot ? undefined : wanted;
  const linkTo = (id: string) => {
    const query = new URLSearchParams({
      arrive,
      leave,
      adults: String(adults),
      children: String(childCount),
      room: id,
      ...(discount && { offer: discount.code }),
    });
    return `/reserve/hotel?${query}#book`;
  };

  return (
    <section className="pick" aria-label="Rooms">
      <h2>Rooms for {describeStay({ startsOn: arrive, endsOn: leave })}</h2>
      {wanted?.whyNot && (
        <p role="alert">Sorry, you can’t book the {wanted.room.name} for this stay any more.</p>
      )}
      {choices.every((c) => c.whyNot) && (
        <p>Nothing fits these dates and guests. Please try other dates.</p>
      )}
      <ul>
        {choices.map(({ room, offer: roomOffer, price, whyNot }) => (
          <li key={room.id} className={whyNot ? "pick__no" : undefined}>
            <div>
              <h3>{room.name}</h3>
              <p>
                {[room.beds, `up to ${room.maxGuests} guests`].filter(Boolean).join(", ")}
              </p>
              {room.about && <p>{room.about}</p>}
            </div>
            <div>
              {whyNot ? (
                <p>{whyNot}</p>
              ) : (
                <>
                  <p>
                    <b>{money(price.totalCents, roomOffer.rates.currency)}</b> for{" "}
                    {countNights(price.nights)}
                    {price.serviceCents > 0 && `, with the ${price.servicePercent}% service fee`}
                    {price.percentOff > 0 && `, after ${price.percentOff}% off${price.discount === "offer" ? "" : " for a longer stay"}`}
                  </p>
                  {chosen?.room.id === room.id ? (
                    <p>Chosen</p>
                  ) : (
                    <Link href={linkTo(room.id)} className="go">
                      Choose<span className="unseen"> {room.name}</span>
                    </Link>
                  )}
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {chosen && (
        <div className="pick__book" id="book">
          <h2>{chosen.room.name}</h2>
          <BookingForm
            key={`${chosen.room.id}${arrive}${leave}`}
            room={chosen.room.id}
            arrive={arrive}
            leave={leave}
            guests={{ adults, children: childCount }}
            offer={chosen.offer}
            price={chosen.price}
            code={discount?.code}
          />
        </div>
      )}
    </section>
  );
}
