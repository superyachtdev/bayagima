import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { CountVisit } from "@/components/count-visit";
import { HotelBookingForm } from "@/components/hotel-booking-form";
import { HotelDates } from "@/components/hotel-dates";
import { StaySwitch } from "@/components/stay-switch";
import { getDb } from "@/db";
import { describeStay, LONGEST_STAY } from "@/lib/bookings";
import { compareSites } from "@/lib/channels";
import { addDays, nightsBetween, todayInSriLanka, type Day } from "@/lib/dates";
import { freeUnitsByType, HOTEL } from "@/lib/hotel";
import { stayRule } from "@/lib/hotel-settings";
import { getHotelOffer, type HotelOffer } from "@/lib/offer";
import { readOffer, type Offer as Discount } from "@/lib/offers";
import { countNights, money, quote, spreadGuests } from "@/lib/rates";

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
type Stay = { arrive: Day; leave: Day; adults: number; childCount: number; rooms: number };

/** Everything chosen so far is in the address, so going back and sharing a link both work. */
async function HotelBooking({ searchParams }: { searchParams: Search }) {
  const query = await searchParams;
  const today = todayInSriLanka();
  const offer = await getHotelOffer(today);
  if (!offer) redirect("/hotel");

  const day = z.iso.date().nullable().catch(null);
  const guests = (min: number, usual: number) =>
    z.coerce.number().int().min(min).max(60).catch(usual);
  const arrive = day.parse(query.arrive ?? null);
  const leave = day.parse(query.leave ?? null);
  const rooms = z.coerce.number().int().min(1).max(offer.mostRooms).catch(1).parse(query.rooms);
  const adults = Math.max(guests(1, 2).parse(query.adults), rooms);
  const childCount = guests(0, 0).parse(query.children);
  const roomIds = z.string().max(400).catch("").parse(query.room ?? "").split(",").filter(Boolean);

  const code = z.string().max(40).catch("").parse(query.offer ?? "");
  const discount = await readOffer(getDb(), HOTEL, code, today);

  const soonest = addDays(today, Math.min(...offer.types.map((t) => t.room.noticeDays)));
  const firstArrival = soonest < offer.opensOn ? offer.opensOn : soonest;
  const nights = arrive && leave ? nightsBetween(arrive, leave) : 0;
  const ready = arrive && leave && arrive >= firstArrival && nights > 0 && nights <= LONGEST_STAY;
  const problem = ready ? stayRule(offer.rules, arrive, nights) : null;
  const stay = ready && !problem ? { arrive, leave, adults, childCount, rooms } : null;

  return (
    <>
      <CountVisit stay="hotel" step="opened" />
      {stay && <CountVisit stay="hotel" step="dates" />}
      <HotelDates
        key={`${arrive}${leave}${adults}${childCount}${rooms}${code}`}
        today={today}
        firstArrival={firstArrival}
        full={offer.full}
        maxGuests={Math.max(...offer.types.map((t) => t.room.maxGuests))}
        mostRooms={offer.mostRooms}
        chosen={{
          arrive: ready ? arrive : null,
          leave: ready ? leave : null,
          adults,
          childCount,
          rooms,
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
      {problem && (
        <p className="note" role="alert">
          {problem}
        </p>
      )}
      {stay && (
        <Rooms stay={stay} offer={offer} today={today} roomIds={roomIds} discount={discount} />
      )}
    </>
  );
}

type RoomsProps = { stay: Stay; offer: HotelOffer; today: Day; roomIds: string[]; discount: Discount | null };

async function Rooms({ stay, offer, today, roomIds, discount }: RoomsProps) {
  const { arrive, leave, adults, childCount, rooms } = stay;
  const free = await freeUnitsByType(
    getDb(),
    offer.types.map((t) => t.room.id),
    arrive,
    leave,
  );
  // Rooms that were chosen already, one after the other, as long as they are still there.
  const picked: HotelOffer["types"] = [];
  let gone: string | null = null;
  const leftOf = (id: string) =>
    (free.get(id)?.length ?? 0) - picked.filter((p) => p.room.id === id).length;
  const isSeveral = rooms > 1;
  const everyone = adults + childCount;
  const largest = Math.max(...offer.types.map((t) => t.room.maxGuests));

  const choose = (type: HotelOffer["types"][number]) => {
    const { room, offer: roomOffer } = type;
    const price = quote(roomOffer.rates, arrive, leave, {
      offerPercent: discount?.percent,
      today,
      // Who sleeps in which room is only known once all rooms are chosen.
      party: isSeveral ? undefined : { adults, children: childCount },
    });
    const sleeps = picked.reduce((sum, p) => sum + p.room.maxGuests, room.maxGuests);
    const toCome = Math.max(rooms - picked.length - 1, 0);
    let whyNot: string | null = null;
    if (everyone > sleeps + toCome * largest) {
      whyNot = isSeveral ? "Too small for all of you." : `Sleeps ${room.maxGuests} at most.`;
    } else if (price.nights < price.minNights) {
      whyNot = `The shortest stay on these dates is ${countNights(price.minNights)}.`;
    } else if (arrive < addDays(today, room.noticeDays)) {
      whyNot = `Please book at least ${room.noticeDays} days ahead.`;
    } else if (leftOf(room.id) < 1) {
      whyNot = "Booked on these dates.";
    }
    return { ...type, price, whyNot };
  };
  for (const id of roomIds.slice(0, rooms)) {
    const type = offer.types.find((t) => t.room.id === id);
    if (!type) continue;
    if (choose(type).whyNot) {
      gone = type.room.name;
      break;
    }
    picked.push(type);
  }
  const isDone = picked.length === rooms;
  const parties = isDone
    ? spreadGuests({ adults, children: childCount }, picked.map((p) => p.room.maxGuests))
    : null;
  // With one room, the list stays so that a guest can compare. With several, it asks for the next.
  const showList = !isSeveral || !isDone;
  const last = !isSeveral && isDone ? picked.pop() : undefined;
  const choices = offer.types.map(choose);
  if (last) picked.push(last);
  const elsewhere = new Map(
    await Promise.all(
      choices.map(
        async (c) =>
          [
            c.room.id,
            // Sites sell the usual price, so more guests or a discount would not compare fairly.
            c.whyNot || c.price.percentOff > 0
              ? []
              : await compareSites(getDb(), c.offer.rates, arrive, leave, c.price.totalCents),
          ] as const,
      ),
    ),
  );

  const linkTo = (ids: string[]) => {
    const query = new URLSearchParams({
      arrive,
      leave,
      adults: String(adults),
      children: String(childCount),
      ...(isSeveral && { rooms: String(rooms) }),
      ...(ids.length > 0 && { room: ids.join(",") }),
      ...(discount && { offer: discount.code }),
    });
    return `/reserve/hotel?${query}#${ids.length === rooms ? "book" : "rooms"}`;
  };
  const ids = picked.map((p) => p.room.id);

  return (
    <section className="pick" aria-label="Rooms" id="rooms">
      <h2>Rooms for {describeStay({ startsOn: arrive, endsOn: leave })}</h2>
      {gone && <p role="alert">Sorry, you can’t book the {gone} for this stay any more.</p>}
      {isSeveral && picked.length > 0 && (
        <ul className="pick__own">
          {picked.map((p, i) => (
            <li key={i}>
              <span>
                Room {i + 1}: <b>{p.room.name}</b>
              </span>
              <Link href={linkTo(ids.filter((_, j) => j !== i))} className="ln" scroll={false}>
                Change<span className="unseen"> room {i + 1}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {isSeveral && !isDone && (
        <p>
          Choose room {picked.length + 1} of {rooms}.
        </p>
      )}
      {showList && choices.every((c) => c.whyNot) && (
        <p>Nothing fits these dates and guests. Please try other dates.</p>
      )}
      {showList && (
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
                      {isSeveral && roomOffer.rates.extraGuests && "From "}
                      <b>{money(price.totalCents, roomOffer.rates.currency)}</b> for{" "}
                      {countNights(price.nights)}
                      {price.serviceCents > 0 && `, with the ${price.servicePercent}% service fee`}
                      {price.percentOff > 0 && `, after ${price.percentOff}% off${price.discount === "offer" ? "" : " for a longer stay"}`}
                    </p>
                    {elsewhere.get(room.id)!.length > 0 && (
                      <p className="pick__else">
                        {elsewhere
                          .get(room.id)!
                          .map((s) => `${money(s.cents, roomOffer.rates.currency)} on ${s.name}`)
                          .join(", ")}
                      </p>
                    )}
                    {last?.room.id === room.id ? (
                      <p>Chosen</p>
                    ) : (
                      <Link
                        href={linkTo(isSeveral ? [...ids, room.id] : [room.id])}
                        className="go"
                        scroll={ids.length + 1 >= rooms}
                      >
                        Choose<span className="unseen"> {room.name}</span>
                      </Link>
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {isDone && !parties && (
        <p role="alert">These rooms don’t fit all of you. Please change one, or the number of guests.</p>
      )}
      {parties && (
        <div className="pick__book" id="book">
          <h2>{isSeveral ? "Your rooms" : picked[0].room.name}</h2>
          <HotelBookingForm
            key={`${ids.join()}${arrive}${leave}`}
            rooms={picked.map(({ room, offer: { rates } }, i) => ({
              id: room.id,
              name: room.name,
              rates,
              party: parties[i],
            }))}
            arrive={arrive}
            leave={leave}
            today={today}
            offer={picked[0].offer}
            plans={offer.plans}
            extras={offer.extras}
            deposit={offer.deposit}
            discount={discount ? { code: discount.code, percent: discount.percent } : undefined}
          />
        </div>
      )}
    </section>
  );
}
