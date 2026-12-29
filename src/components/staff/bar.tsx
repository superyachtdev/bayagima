import Link from "next/link";
import { leave } from "@/app/staff/actions";
import { SaveDeskList } from "./save-desk-list";
import type { StaffMember } from "@/lib/staff";

type Page = { href: string; name: string; managers?: boolean; also?: StaffMember["role"] };

const GROUPS: { name: string; pages: Page[] }[] = [
  {
    name: "Hotel",
    pages: [
      { href: "/staff/today", name: "Today" },
      { href: "/staff/calendar", name: "Calendar" },
      { href: "/staff/guests", name: "Guests" },
      { href: "/staff/emails", name: "Emails", managers: true },
      { href: "/staff/orders", name: "Orders", also: "service" },
      { href: "/staff/housekeeping", name: "Housekeeping", also: "housekeeping" },
      { href: "/staff/repairs", name: "Repairs", also: "housekeeping" },
      { href: "/staff/rooms", name: "Rooms", managers: true },
      { href: "/staff/rates?room=hotel", name: "Rates", managers: true },
    ],
  },
  {
    name: "Money",
    pages: [
      { href: "/staff/close", name: "Close the day", managers: true },
      { href: "/staff/reports", name: "Reports", managers: true },
      { href: "/staff/register", name: "Guest register", managers: true },
      { href: "/staff/settings", name: "Settings", managers: true },
    ],
  },
  {
    name: "Villa",
    pages: [
      { href: "/staff", name: "Bookings" },
      { href: "/staff/dates", name: "Dates" },
      { href: "/staff/rates", name: "Rates", managers: true },
    ],
  },
  { name: "Sales", pages: [{ href: "/staff/discounts", name: "Discount codes", managers: true }] },
  { name: "Team", pages: [{ href: "/staff/logins", name: "Logins", managers: true }] },
];

export function Bar({ who, here }: { who: StaffMember; here: string }) {
  return (
    <header className="bar">
      <b>Bayagima</b>
      {(who.role === "manager" || who.role === "staff") && <SaveDeskList />}
      <nav aria-label="Backend">
        {GROUPS.map((group) => {
          const pages = group.pages.filter((page) =>
            who.role === "manager" ||
            page.also === who.role ||
            (who.role === "staff" && !page.managers),
          );
          return (
            pages.length > 0 && (
              <div key={group.name}>
                <small>{group.name}</small>
                {pages.map((page) => (
                  <Link
                    key={page.href}
                    href={page.href}
                    aria-label={`${group.name}: ${page.name}`}
                    aria-current={page.href === here ? "page" : undefined}
                  >
                    {page.name}
                  </Link>
                ))}
              </div>
            )
          );
        })}
      </nav>
      <form action={leave}>
        <span>{who.name}</span>
        <button className="plain">Sign out</button>
      </form>
    </header>
  );
}
