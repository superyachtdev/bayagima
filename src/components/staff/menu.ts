import type { IconName } from "./icon";
import type { Permission } from "@/lib/permissions";

type Page = {
  href: string;
  name: string;
  icon: IconName;
  /** Who sees it. The page itself asks for the same. */
  needs: Permission | "owner" | "own login";
};

export const MENU: { name: string; pages: Page[] }[] = [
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
      { href: "/staff/discounts", name: "Discount codes", icon: "discounts", needs: "discounts" },
      { href: "/staff/rooms", name: "Rooms", icon: "rooms", needs: "rooms" },
      { href: "/staff/emails", name: "Emails to guests", icon: "note", needs: "emails" },
    ],
  },
  {
    name: "Money",
    pages: [
      { href: "/staff/close", name: "Close the day", icon: "close", needs: "close-day" },
      { href: "/staff/reports", name: "Reports", icon: "reports", needs: "reports" },
      { href: "/staff/register", name: "Guest register", icon: "register", needs: "register" },
    ],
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
      { href: "/staff/staff-register", name: "Staff register", icon: "register", needs: "team" },
      { href: "/staff/team", name: "Manage staff", icon: "team", needs: "team" },
    ],
  },
  {
    name: "Setup",
    pages: [
      { href: "/staff/settings", name: "Settings", icon: "settings", needs: "settings" },
      { href: "/staff/logins", name: "Logins", icon: "logins", needs: "logins" },
      { href: "/staff/groups", name: "Groups", icon: "groups", needs: "owner" },
    ],
  },
];
