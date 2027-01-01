import type { IconName } from "./icon";
import type { Permission } from "@/lib/permissions";

export type Page = {
  href: string;
  name: string;
  icon: IconName;
  /** Who sees it. The page itself asks for the same. */
  needs: Permission | "owner" | "own login";
  /** Opened now and then, not every day. It goes under More where the menu is long. */
  rare?: true;
};

type Section = { name: string; pages: Page[] };

export const MENU: Section[] = [
  {
    name: "Front desk",
    pages: [
      { href: "/staff/today", name: "Today", icon: "today", needs: "bookings" },
      { href: "/staff/calendar", name: "Calendar", icon: "calendar", needs: "bookings" },
      { href: "/staff/bookings", name: "Bookings", icon: "bookings", needs: "bookings" },
      { href: "/staff/inbox", name: "Inbox", icon: "emails", needs: "own login" },
      { href: "/staff/guests", name: "Guests", icon: "guests", needs: "guests" },
    ],
  },
  {
    name: "Service",
    pages: [
      {
        href: "/staff/housekeeping",
        name: "Housekeeping",
        icon: "housekeeping",
        needs: "housekeeping",
      },
      { href: "/staff/repairs", name: "Jobs and repairs", icon: "repairs", needs: "repairs" },
      { href: "/staff/orders", name: "Orders", icon: "orders", needs: "orders" },
    ],
  },
  {
    name: "Stock",
    pages: [
      { href: "/staff/stock/hotel", name: "Hotel stock", icon: "stock", needs: "hotel-stock" },
      { href: "/staff/stock/villa", name: "Villa stock", icon: "stock", needs: "villa-stock" },
    ],
  },
  {
    name: "Rooms and sales",
    pages: [
      { href: "/staff/rates?room=hotel", name: "Rates", icon: "rates", needs: "hotel-rates" },
      { href: "/staff/discounts", name: "Discount codes", icon: "discounts", needs: "discounts", rare: true },
      { href: "/staff/rooms", name: "Rooms", icon: "rooms", needs: "rooms", rare: true },
      { href: "/staff/emails", name: "Emails to guests", icon: "note", needs: "emails", rare: true },
    ],
  },
  {
    name: "Money",
    pages: [
      { href: "/staff/close", name: "Close the day", icon: "close", needs: "close-day" },
      { href: "/staff/reports", name: "Reports", icon: "reports", needs: "reports" },
      { href: "/staff/register", name: "Guest register", icon: "register", needs: "register", rare: true },
    ],
  },
  {
    name: "Marketing",
    pages: [{ href: "/staff/ads", name: "Ads and checkout", icon: "ads", needs: "ads" }],
  },
  {
    name: "The Villa",
    pages: [
      { href: "/staff", name: "Villa bookings", icon: "villa", needs: "villa-bookings" },
      { href: "/staff/dates", name: "Villa dates", icon: "dates", needs: "villa-dates" },
      { href: "/staff/rates", name: "Villa rates", icon: "rates", needs: "villa-rates" },
    ],
  },
  {
    name: "Staff",
    pages: [
      { href: "/staff/roster", name: "Staff roster", icon: "roster", needs: "team" },
      { href: "/staff/staff-register", name: "Staff register", icon: "register", needs: "team", rare: true },
      { href: "/staff/team", name: "Manage staff", icon: "team", needs: "team", rare: true },
    ],
  },
  {
    name: "Setup",
    pages: [
      { href: "/staff/settings", name: "Settings", icon: "settings", needs: "settings", rare: true },
      { href: "/staff/logins", name: "Logins", icon: "logins", needs: "logins", rare: true },
      { href: "/staff/groups", name: "Groups", icon: "groups", needs: "owner", rare: true },
    ],
  },
];

/** The big buttons of simple mode. Each shows to people who can do at least one of `needs`. */
export const SCREENS: { href: string; name: string; needs: Permission[] }[] = [
  { href: "/staff/simple/arriving", name: "Guest arriving", needs: ["check-in"] },
  { href: "/staff/simple/leaving", name: "Guest leaving", needs: ["check-in"] },
  { href: "/staff/simple/order", name: "Take an order", needs: ["orders"] },
  { href: "/staff/simple/orders", name: "Kitchen and bar", needs: ["orders"] },
  { href: "/staff/simple/tabs", name: "Running tabs", needs: ["orders"] },
  { href: "/staff/simple/tables", name: "Outside guests", needs: ["orders"] },
  { href: "/staff/simple/cleaning", name: "Rooms to clean", needs: ["housekeeping"] },
  { href: "/staff/simple/repairs", name: "Something is broken", needs: ["repairs"] },
  { href: "/staff/simple/stock/hotel", name: "Hotel stock", needs: ["hotel-stock"] },
  { href: "/staff/simple/stock/villa", name: "Villa stock", needs: ["villa-stock"] },
  { href: "/staff/simple/villa", name: "The Villa", needs: ["villa-bookings", "villa-dates"] },
];

/** A menu with more pages than this is long, so what is opened now and then moves under More. */
const LONG = 10;

type Who = { can: Permission[]; owner?: boolean };

const sectionsOf = ({ can, owner }: Who): Section[] =>
  MENU.map((section) => ({
    ...section,
    pages: section.pages.filter(
      ({ needs }) =>
        needs === "own login" || (needs === "owner" ? owner === true : can.includes(needs)),
    ),
  })).filter((section) => section.pages.length > 0);

/** What a group could have in front of it: the pages of the menu, or the buttons of simple mode. */
export const choicesFor = (can: Permission[], simple: boolean): { href: string; name: string }[] =>
  simple
    ? SCREENS.filter(({ needs }) => needs.some((p) => can.includes(p)))
    : sectionsOf({ can }).flatMap((section) => section.pages);

/** What goes under More while the owner has not chosen it for a group. */
export function suggestTucked(who: Who, simple = false): string[] {
  const pages = simple ? [] : sectionsOf(who).flatMap((section) => section.pages);
  return pages.length > LONG ? pages.filter((page) => page.rare).map((page) => page.href) : [];
}

/** The menu of the normal view. Everything someone may open is in it, here or under More. */
export function readMenu(who: Who & { tucked: string[] | null }): { main: Section[]; more: Section[] } {
  const all = sectionsOf(who);
  const tucked = who.tucked ?? suggestTucked(who);
  const keep = (wanted: (page: Page) => boolean) =>
    all
      .map((section) => ({ ...section, pages: section.pages.filter(wanted) }))
      .filter((section) => section.pages.length > 0);
  return {
    main: keep((page) => !tucked.includes(page.href)),
    more: keep((page) => tucked.includes(page.href)),
  };
}
