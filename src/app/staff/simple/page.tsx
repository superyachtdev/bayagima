import type { Metadata } from "next";
import Link from "next/link";
import { requireAnyone } from "../session";
import { clockOut } from "../team-actions";
import { Big, EasyPage } from "@/components/simple/easy";
import { LanguagePicker } from "@/components/simple/language-picker";
import { LateOrders } from "@/components/simple/late-orders";
import { W } from "@/components/simple/words";
import { Icon } from "@/components/staff/icon";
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
  "/staff/today",
  "/staff/housekeeping",
  "/staff/repairs",
  "/staff/orders",
  "/staff",
  "/staff/dates",
  "/staff/stock/hotel",
  "/staff/stock/villa",
]);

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
  const others = [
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
      {day && (
        <section>
          <h2>{W.frontDesk}</h2>
          <div className="bigs">
            <Big href="/staff/simple/arriving" icon="arrive" name={W.arriving}>
              {W.arrivingCount(
                day.arriving.filter((s) => !s.booking.arrivedAt).length + day.missing.length,
              )}
            </Big>
            <Big href="/staff/simple/leaving" icon="depart" name={W.leaving}>
              {W.leavingCount(
                day.leaving.filter((s) => s.booking.arrivedAt && !s.booking.leftAt).length +
                  day.overdue.length,
              )}
            </Big>
          </div>
        </section>
      )}
      {orders && <LateOrders />}
      {(orders || rooms || repairs) && (
        <section>
          <h2>{W.service}</h2>
          <div className="bigs">
            {orders && (
              <>
                <Big href="/staff/simple/order" icon="plus" name={W.takeOrder}>
                  {W.takeOrderHelp}
                </Big>
                <Big href="/staff/simple/orders" icon="orders" name={W.orders}>
                  {phones.length > 0 ? W.phoneCount(phones.length) : W.ordersCount(orders.open.length)}
                </Big>
                <Big href="/staff/simple/tabs" icon="bookings" name={W.tabs}>
                  {W.tabsButton}
                </Big>
                <Big href="/staff/simple/tables" icon="money" name={W.outsideGuests}>
                  {W.tablesCount(tables.length)}
                </Big>
              </>
            )}
            {rooms && (
              <Big href="/staff/simple/cleaning" icon="housekeeping" name={W.cleaning}>
                {W.cleaningCount(rooms.filter((r) => r.cleaning === "dirty" && !r.closed).length)}
              </Big>
            )}
            {/* Only while there is something, so that the screen stays short. */}
            {jobs && jobs.open.length > 0 && (
              <Big href="/staff/simple/jobs" icon="bell" name={W.toDo}>
                {W.toDoCount(jobs.open.length)}
              </Big>
            )}
            {repairs && (
              <Big href="/staff/simple/repairs" icon="repairs" name={W.repairs}>
                {W.repairsCount(repairs.open.length)}
              </Big>
            )}
          </div>
        </section>
      )}
      {(hotelStock || villaStock) && (
        <section>
          <h2>{W.stock}</h2>
          <div className="bigs">
            {hotelStock && (
              <Big href="/staff/simple/stock/hotel" icon="stock" name={W.stockOf.hotel}>
                {W.stockButton(hotelStock.filter(isLow).length)}
              </Big>
            )}
            {villaStock && (
              <Big href="/staff/simple/stock/villa" icon="stock" name={W.stockOf.villa}>
                {W.stockButton(villaStock.filter(isLow).length)}
              </Big>
            )}
          </div>
        </section>
      )}
      {(may("villa-bookings") || may("villa-dates")) && (
        <section>
          <h2>{W.villa}</h2>
          <div className="bigs">
            <Big href="/staff/simple/villa" icon="villa" name={W.villa}>
              {W.villaHelp}
            </Big>
          </div>
        </section>
      )}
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
            {others.map(({ href, name }) => (
              <li key={href}>
                <Link href={href} prefetch={false}>
                  {name}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </EasyPage>
  );
}
