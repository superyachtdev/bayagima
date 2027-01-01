import type { Metadata } from "next";
import Link from "next/link";
import { requireAnyone } from "../session";
import { clockOut } from "../team-actions";
import { Big, EasyPage } from "@/components/simple/easy";
import { LanguagePicker } from "@/components/simple/language-picker";
import { LateOrders } from "@/components/simple/late-orders";
import { W } from "@/components/simple/words";
import { Icon, type IconName } from "@/components/staff/icon";
import { MENU } from "@/components/staff/menu";
import { getDb } from "@/db";
import { todayInSriLanka } from "@/lib/dates";
import { readDay } from "@/lib/front-desk";
import { readRepairs, readRoomsToday } from "@/lib/housekeeping";
import { readJobs } from "@/lib/jobs";
import { readOrders } from "@/lib/orders";
import { readFromPhones } from "@/lib/phone-orders";
import { language } from "@/lib/language";
import type { Permission } from "@/lib/permissions";
import { OWNER_ID } from "@/lib/staff";
import { isLow, readIngredients } from "@/lib/stock";
import { openTables } from "@/lib/tables";

export const metadata: Metadata = { title: "Home" };

/** Pages of the normal view that simple mode has its own screens for. */
const HAS_SIMPLE = new Set([
  // The green button beside the greeting.
  "/staff/calendar",
  "/staff/today",
  "/staff/housekeeping",
  "/staff/repairs",
  "/staff/orders",
  "/staff",
  "/staff/dates",
  "/staff/stock/hotel",
  "/staff/stock/villa",
]);

type Button = { href: string; icon: IconName; name: string; about: string };

/** Simple mode starts here: one big button for each job, only the jobs this person may do. */
export default async function SimplePage() {
  const who = await requireAnyone();
  const may = (p: Permission) => who.can.includes(p);
  const db = getDb();
  const today = todayInSriLanka();
  const [day, rooms, orders, repairs, tables, hotelStock, villaStock, jobs, phones] = await Promise.all([
    may("check-in") ? readDay(db, today) : null,
    may("housekeeping") ? readRoomsToday(db, today) : null,
    may("orders") ? readOrders(db) : null,
    may("repairs") ? readRepairs(db) : null,
    may("orders") ? openTables(db) : [],
    may("hotel-stock") ? readIngredients(db, "hotel") : null,
    may("villa-stock") ? readIngredients(db, "villa") : null,
    may("repairs") ? readJobs(db, today) : null,
    may("orders") ? readFromPhones(db) : [],
  ]);
  const all: { name: string; buttons: Button[] }[] = [
    {
      name: W.frontDesk,
      buttons: day
        ? [
            {
              href: "/staff/simple/arriving",
              icon: "arrive",
              name: W.arriving,
              about: W.arrivingCount(
                day.arriving.filter((s) => !s.booking.arrivedAt).length + day.missing.length,
              ),
            },
            {
              href: "/staff/simple/leaving",
              icon: "depart",
              name: W.leaving,
              about: W.leavingCount(
                day.leaving.filter((s) => s.booking.arrivedAt && !s.booking.leftAt).length +
                  day.overdue.length,
              ),
            },
          ]
        : [],
    },
    {
      name: W.service,
      buttons: [
        ...(orders
          ? ([
              {
                href: "/staff/simple/order",
                icon: "plus",
                name: W.takeOrder,
                about: W.takeOrderHelp,
              },
              {
                href: "/staff/simple/orders",
                icon: "orders",
                name: W.orders,
                about:
                  phones.length > 0 ? W.phoneCount(phones.length) : W.ordersCount(orders.open.length),
              },
              { href: "/staff/simple/tabs", icon: "bookings", name: W.tabs, about: W.tabsButton },
              {
                href: "/staff/simple/tables",
                icon: "money",
                name: W.outsideGuests,
                about: W.tablesCount(tables.length),
              },
            ] satisfies Button[])
          : []),
        ...(rooms
          ? [
              {
                href: "/staff/simple/cleaning",
                icon: "housekeeping" as const,
                name: W.cleaning,
                about: W.cleaningCount(
                  rooms.filter((r) => r.cleaning === "dirty" && !r.closed).length,
                ),
              },
            ]
          : []),
        // Only while there is something, so that the screen stays short.
        ...(jobs && jobs.open.length > 0
          ? [
              {
                href: "/staff/simple/jobs",
                icon: "bell" as const,
                name: W.toDo,
                about: W.toDoCount(jobs.open.length),
              },
            ]
          : []),
        ...(repairs
          ? [
              {
                href: "/staff/simple/repairs",
                icon: "repairs" as const,
                name: W.repairs,
                about: W.repairsCount(repairs.open.length),
              },
            ]
          : []),
      ],
    },
    {
      name: W.stock,
      buttons: [
        ...(hotelStock
          ? [
              {
                href: "/staff/simple/stock/hotel",
                icon: "stock" as const,
                name: W.stockOf.hotel,
                about: W.stockButton(hotelStock.filter(isLow).length),
              },
            ]
          : []),
        ...(villaStock
          ? [
              {
                href: "/staff/simple/stock/villa",
                icon: "stock" as const,
                name: W.stockOf.villa,
                about: W.stockButton(villaStock.filter(isLow).length),
              },
            ]
          : []),
      ],
    },
    {
      name: W.villa,
      buttons:
        may("villa-bookings") || may("villa-dates")
          ? [{ href: "/staff/simple/villa", icon: "villa", name: W.villa, about: W.villaHelp }]
          : [],
    },
  ];
  // The owner can move a group's buttons to the list at the bottom, under Groups.
  const isTucked = ({ href }: Button) => who.simple && !!who.tucked?.includes(href);
  const sections = all
    .map(({ name, buttons }) => ({ name, buttons: buttons.filter((b) => !isTucked(b)) }))
    .filter(({ buttons }) => buttons.length > 0);
  const others: { href: string; name: string; about?: string }[] = [
    ...all.flatMap(({ buttons }) => buttons.filter(isTucked)),
    ...(jobs && jobs.open.length === 0 ? [{ href: "/staff/simple/jobs", name: W.toDo }] : []),
    ...(may("book") ? [{ href: "/staff/bookings/new", name: "New booking" }] : []),
    // What only the normal pages can do.
    ...(may("room-checks") ? [{ href: "/staff/housekeeping", name: "Who cleans which room" }] : []),
    ...(may("messages") ? [{ href: "/staff/guests/messages", name: "Guest messages" }] : []),
    ...(may("orders") ? [{ href: "/staff/orders/menu", name: "Menu and what is sold out" }] : []),
    ...(may("villa-refunds") ? [{ href: "/staff", name: "Cancel a villa booking" }] : []),
    ...MENU.flatMap((group) => group.pages).filter(
      ({ href, needs }) =>
        !HAS_SIMPLE.has(href) && needs !== "own login" && (needs === "owner" ? who.id === OWNER_ID : may(needs)),
    ),
  ];

  return (
    <EasyPage
      who={who}
      title={W.hello(who.name)}
      about={who.can.length > 0 ? W.whatNow : undefined}
      beside={
        <div className="easy__beside">
          {may("bookings") && (
            <Link href="/staff/calendar" prefetch={false} className="as-button easy__calendar">
              <Icon name="calendar" /> {W.seeCalendar}
            </Link>
          )}
          {who.shiftId && (
            <form action={clockOut}>
              <button className="plain">
                <Icon name="leave" /> {W.clockOut}
              </button>
            </form>
          )}
        </div>
      }
    >
      <LanguagePicker now={language()} />
      {who.can.length === 0 && <p className="bad">{W.nothingAllowed}</p>}
      {orders && <LateOrders />}
      {sections.map(({ name, buttons }) => (
        <section key={name}>
          <h2>{name}</h2>
          <div className="bigs">
            {buttons.map((button) => (
              <Big key={button.href} href={button.href} icon={button.icon} name={button.name}>
                {button.about}
              </Big>
            ))}
          </div>
        </section>
      ))}
      {who.personId && (
        <section>
          <h2>{W.forYou}</h2>
          <div className="bigs">
            <Big href="/staff/simple/shifts" icon="roster" name={W.myShifts}>
              {W.myShiftsHelp}
            </Big>
          </div>
        </section>
      )}
      {others.length > 0 && (
        <details className="easy__more">
          <summary>{W.otherJobs}</summary>
          <ul className="list">
            {others.map(({ href, name, about }) => (
              <li key={href}>
                <Link href={href} prefetch={false}>
                  {name}
                  {about && <small>{about}</small>}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </EasyPage>
  );
}
