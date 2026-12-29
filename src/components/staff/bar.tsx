import Link from "next/link";
import { leave } from "@/app/staff/actions";
import { Icon, type IconName } from "./icon";
import { SaveDeskList } from "./save-desk-list";
import type { StaffMember } from "@/lib/staff";

type Page = {
  href: string;
  name: string;
  icon: IconName;
  managers?: boolean;
  also?: StaffMember["role"];
};

const GROUPS: { name: string; pages: Page[] }[] = [
  {
    name: "Front desk",
    pages: [
      { href: "/staff/today", name: "Today", icon: "today" },
      { href: "/staff/calendar", name: "Calendar", icon: "calendar" },
      { href: "/staff/bookings", name: "Bookings", icon: "bookings" },
      { href: "/staff/guests", name: "Guests", icon: "guests" },
    ],
  },
  {
    name: "Service",
    pages: [
      {
        href: "/staff/housekeeping",
        name: "Housekeeping",
        icon: "housekeeping",
        also: "housekeeping",
      },
      { href: "/staff/repairs", name: "Repairs", icon: "repairs", also: "housekeeping" },
      { href: "/staff/orders", name: "Orders", icon: "orders", also: "service" },
    ],
  },
  {
    name: "Rooms and sales",
    pages: [
      { href: "/staff/rates?room=hotel", name: "Rates", icon: "rates", managers: true },
      { href: "/staff/discounts", name: "Discount codes", icon: "discounts", managers: true },
      { href: "/staff/rooms", name: "Rooms", icon: "rooms", managers: true },
      { href: "/staff/emails", name: "Emails", icon: "emails", managers: true },
    ],
  },
  {
    name: "Money",
    pages: [
      { href: "/staff/close", name: "Close the day", icon: "close", managers: true },
      { href: "/staff/reports", name: "Reports", icon: "reports", managers: true },
      { href: "/staff/register", name: "Guest register", icon: "register", managers: true },
    ],
  },
  {
    name: "The Villa",
    pages: [
      { href: "/staff", name: "Villa bookings", icon: "villa" },
      { href: "/staff/dates", name: "Villa dates", icon: "dates" },
      { href: "/staff/rates", name: "Villa rates", icon: "rates", managers: true },
    ],
  },
  {
    name: "Setup",
    pages: [
      { href: "/staff/settings", name: "Settings", icon: "settings", managers: true },
      { href: "/staff/logins", name: "Logins", icon: "logins", managers: true },
    ],
  },
];

const ROLES = {
  manager: "Manager",
  staff: "Staff",
  housekeeping: "Housekeeping",
  service: "Kitchen and pool",
} satisfies Record<StaffMember["role"], string>;

/** The menu on the left, the line at the top, and on a phone the buttons at the bottom. */
export function Bar({ who, here }: { who: StaffMember; here: string }) {
  const isDesk = who.role === "manager" || who.role === "staff";
  const groups = GROUPS.map((group) => ({
    ...group,
    pages: group.pages.filter(
      (page) =>
        who.role === "manager" ||
        page.also === who.role ||
        (who.role === "staff" && !page.managers),
    ),
  })).filter((group) => group.pages.length > 0);
  const all = groups.flatMap((group) => group.pages);
  const link = (page: Page) => (
    <Link
      key={page.href}
      href={page.href}
      prefetch={false}
      aria-current={page.href === here ? "page" : undefined}
    >
      <Icon name={page.icon} />
      <span>{page.name}</span>
    </Link>
  );

  return (
    <>
      {isDesk && <SaveDeskList />}
      {/* On a phone this is a popover. The key closes it when another page opens. */}
      <nav key={here} id="menu" popover="auto" className="side" aria-label="Backend">
        <b className="side__name">Bayagima</b>
        {groups.map((group) => (
          <div key={group.name}>
            <small>{group.name}</small>
            {group.pages.map(link)}
          </div>
        ))}
      </nav>

      <header className="topline">
        <b className="topline__name">Bayagima</b>
        {isDesk && (
          <form action="/staff/bookings" role="search" className="seek">
            <Icon name="search" />
            <input
              name="q"
              type="search"
              aria-label="Find a booking by name, reference, email or phone"
              placeholder="Find a booking"
              maxLength={120}
            />
          </form>
        )}
        {isDesk && (
          <Link href="/staff/bookings/new" className="as-button topline__new" prefetch={false}>
            <Icon name="plus" />
            <span>New booking</span>
          </Link>
        )}
        <form action={leave} className="me">
          <span className="me__face" aria-hidden="true">
            {who.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="me__name">
            {who.name}
            <small>{ROLES[who.role]}</small>
          </span>
          <button className="plain" aria-label="Sign out" title="Sign out">
            <Icon name="leave" />
          </button>
        </form>
      </header>

      <nav className="thumb" aria-label="Main pages">
        {all.slice(0, all.length > 5 ? 4 : 5).map(link)}
        {all.length > 5 && (
          <button type="button" popoverTarget="menu">
            <Icon name="menu" />
            <span>Menu</span>
          </button>
        )}
      </nav>
    </>
  );
}
