import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Month } from "../../forms";
import { requireStaff } from "../../session";
import { AdTabs } from "@/components/staff/ad-tabs";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { MonthSteps } from "@/components/staff/month-steps";
import { Tile } from "@/components/staff/tile";
import { getDb } from "@/db";
import { describeStay, releaseOldHolds } from "@/lib/bookings";
import { countedSince, readCheckout, type Count, type Left, type Steps } from "@/lib/checkout";
import { formatDay, formatTime, monthAt, todayInSriLanka } from "@/lib/dates";
import { getServices } from "@/lib/offer";
import { isFirst } from "@/lib/place";
import { money } from "@/lib/rates";

export const metadata: Metadata = { title: "Checkout" };

const STEPS: [keyof Steps, string][] = [
  ["opened", "Opened the booking page"],
  ["dates", "Chose dates"],
  ["details", "Started filling in their details"],
  ["payment", "Went on to payment"],
  ["paid", "Paid"],
];

const HOW: Record<Left["how"], string> = {
  paying: "May still be paying",
  left: "Left without paying",
  gone: "Airbnb sold the dates first",
};

export default async function CheckoutPage({ searchParams }: PageProps<"/staff/ads/checkout">) {
  const who = await requireStaff("ads");
  if (!isFirst()) redirect("/staff/today");
  const db = getDb();
  const services = getServices(db);
  // So that nobody who left long ago still looks as if they were paying.
  if (services) await releaseOldHolds(services);
  const today = todayInSriLanka();
  const month = Month.catch(today.slice(0, 7)).parse((await searchParams).month);
  const [{ site, villa, hotel, left }, since] = await Promise.all([readCheckout(db, month), countedSince(db)]);
  const { name, days } = monthAt(`${month}-01`, 0);
  const people = villa.payment.all + hotel.payment.all;
  const paid = villa.paid.all + hotel.paid.all;
  const hasHotel = Object.values(hotel).some((count) => count.all > 0);

  return (
    <>
      <Bar who={who} here="/staff/ads" />
      <main>
        <Head title="Checkout" about={name}>
          <MonthSteps page="/staff/ads/checkout" month={month} today={today} />
        </Head>
        <AdTabs here="checkout" />
        {(!since || since > days[0]) && (
          <p>
            {since
              ? `Visits are counted since ${formatDay(since, { day: "numeric", month: "long", year: "numeric" })}.`
              : "No visits have been counted yet."}{" "}
            Payments go back further, so here they can be more than the visits.
          </p>
        )}
        <dl className="tiles">
          <Tile name="Visits to the website" value={site.all}>
            {site.fromAd} from Google ads
          </Tile>
          <Tile name="Opened a booking page" value={villa.opened.all + hotel.opened.all}>
            {villa.opened.fromAd + hotel.opened.fromAd} from Google ads
          </Tile>
          <Tile name="Went on to payment" value={people}>
            {people === 1 ? "person" : "people"}
          </Tile>
          <Tile name="Left at the payment" value={left.length}>
            {paid} paid
          </Tile>
        </dl>
        <Funnel title="The Villa" steps={villa} />
        {hasHotel && <Funnel title="The Hotel" steps={hotel} />}
        <Leavers left={left} />
        <p>
          <small>
            The first three steps count visits, so someone who comes back counts again. The last two
            count people. Visits from browsers where staff are signed in, and from robots, are left
            out. Some visits from ads can’t be recognised, so the real number can be a little higher.
          </small>
        </p>
      </main>
    </>
  );
}

function Funnel({ title, steps }: { title: string; steps: Steps }) {
  const most = Math.max(...STEPS.map(([step]) => steps[step].all), 1);
  return (
    <section className="card">
      <h2>{title}</h2>
      <p>How far people got.</p>
      <div className="scroll">
        <table className="grid grid--cards funnel">
          <thead>
            <tr>
              <th>Step</th>
              <th className="num">All</th>
              <th className="num">From Google ads</th>
              <th className="num">Stopped here</th>
            </tr>
          </thead>
          <tbody>
            {STEPS.map(([step, name], i) => (
              <tr key={step}>
                <td>
                  {name}
                  <i style={{ width: `${(steps[step].all / most) * 100}%` }} aria-hidden="true" />
                </td>
                <td className="num" data-name="All">
                  {steps[step].all}
                </td>
                <td className="num" data-name="From Google ads">
                  {steps[step].fromAd}
                </td>
                <td className="num" data-name="Stopped here">
                  {i < STEPS.length - 1 && stopped(steps[step], steps[STEPS[i + 1][0]])}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function stopped(here: Count, next: Count): string {
  const gone = here.all - next.all;
  // In the month when counting began, a later step can have more.
  return here.all === 0 || gone < 0 ? "–" : `${gone} (${Math.round((gone / here.all) * 100)}%)`;
}

const Leavers = ({ left }: { left: Left[] }) => (
  <section className="card">
    <h2>Got to the payment and didn’t pay</h2>
    <p>
      They gave their details to book, not for news or offers. So at most write once, to ask if
      something went wrong.
    </p>
    {left.length === 0 && <p className="none">Nobody in this month.</p>}
    {left.length > 0 && (
      <div className="scroll">
        <table className="grid grid--cards leavers">
          <thead>
            <tr>
              <th>Guest</th>
              <th>Stay</th>
              <th className="num">Price</th>
              <th>When</th>
              <th>What happened</th>
            </tr>
          </thead>
          <tbody>
            {left.map((b) => (
              <tr key={b.id}>
                <td>
                  <b>{b.name}</b>
                  <br />
                  <a href={`mailto:${b.email}`}>{b.email}</a>
                  <br />
                  {b.phone}
                </td>
                <td data-name="Stay">
                  {b.isVilla ? "The Villa" : "The Hotel"}, {describeStay(b)}
                </td>
                <td className="num" data-name="Price">
                  {money(b.cents, b.currency)}
                </td>
                <td data-name="When">{formatTime(b.at)}</td>
                <td data-name="What happened">
                  {HOW[b.how]}
                  {b.tries > 1 && `, tried ${b.tries} times`}
                  {b.fromAd && ", from a Google ad"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </section>
);
