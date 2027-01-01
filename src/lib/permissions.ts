/**
 * Everything a staff group can be allowed to do. The owner ticks these one by one under Groups.
 * The browser may read this file, but only `requireStaff` on the server decides.
 *
 * To add one: put it here, ask for it with `requireStaff`, and add it to the groups that should
 * have it with a migration, because existing groups don't get it by themselves.
 */
import { isFirst } from "./place";

type About = { area: string; name: string; needs?: string };

const LIST = {
  bookings: {
    area: "Front desk",
    name: "See Today, the calendar and all hotel bookings and bills",
  },
  book: { area: "Front desk", name: "Add, move and change bookings", needs: "bookings" },
  "agree-price": { area: "Front desk", name: "Agree another price for a stay", needs: "book" },
  "close-rooms": { area: "Front desk", name: "Close rooms and open them again", needs: "bookings" },
  partners: {
    area: "Front desk",
    name: "See and change travel agents and companies, and their commission",
    needs: "bookings",
  },
  "check-in": {
    area: "Front desk",
    name: "Check guests in and out, and see passport details",
    needs: "bookings",
  },
  "leave-owing": {
    area: "Front desk",
    name: "Let a guest leave with an open bill",
    needs: "check-in",
  },

  bills: {
    area: "Guest bills",
    name: "Add and take off extras, and split bills",
    needs: "bookings",
  },
  "bill-discounts": { area: "Guest bills", name: "Give a discount on a bill", needs: "bookings" },
  payments: {
    area: "Guest bills",
    name: "Record money received and given back by hand",
    needs: "bookings",
  },
  invoices: { area: "Guest bills", name: "Make, email and cancel invoices", needs: "bookings" },
  "hotel-refunds": {
    area: "Guest bills",
    name: "Cancel hotel bookings and refund guests",
    needs: "bookings",
  },

  guests: { area: "Guests", name: "See guest profiles" },
  messages: { area: "Guests", name: "Read and answer messages from guests", needs: "guests" },
  "guest-edit": { area: "Guests", name: "Change and merge profiles", needs: "guests" },
  "guest-delete": {
    area: "Guests",
    name: "Download or delete everything about a guest",
    needs: "guests",
  },

  housekeeping: { area: "Service", name: "See which rooms to clean, and mark them clean" },
  "room-checks": {
    area: "Service",
    name: "Mark rooms as checked, and choose who cleans them",
    needs: "housekeeping",
  },
  repairs: { area: "Service", name: "Report repairs and mark them fixed" },
  orders: { area: "Service", name: "Take and serve food and drink orders, and take payment from outside guests" },
  menu: { area: "Service", name: "Change the menu and its prices", needs: "orders" },

  "hotel-stock": { area: "Stock", name: "See the hotel’s stock, and enter deliveries, waste and counts" },
  "villa-stock": {
    area: "Stock",
    name: "See the villa’s stock, and enter deliveries, waste and counts",
  },
  recipes: { area: "Stock", name: "Change ingredients and recipes, for each stock they can see" },

  "hotel-rates": { area: "Rooms and sales", name: "Change hotel rates and booking terms" },
  discounts: { area: "Rooms and sales", name: "Make and stop discount codes, hotel and villa" },
  rooms: { area: "Rooms and sales", name: "Change rooms, room types and the opening date" },
  emails: { area: "Rooms and sales", name: "Change emails and send news to guests" },

  "close-day": { area: "Money", name: "Close the day" },
  reports: { area: "Money", name: "See reports and income, hotel and villa" },
  register: { area: "Money", name: "See and download the guest register, with passport details" },

  ads: { area: "Marketing", name: "See what the Google ads cost and bring, and who leaves before paying" },

  "villa-bookings": { area: "The Villa", name: "See villa bookings" },
  "villa-refunds": {
    area: "The Villa",
    name: "Cancel villa bookings and refund guests",
    needs: "villa-bookings",
  },
  "villa-dates": { area: "The Villa", name: "See and block villa dates" },
  "villa-rates": { area: "The Villa", name: "Change villa rates and booking terms" },

  team: { area: "Staff", name: "Plan the roster, correct hours, and change who works here" },
  salaries: {
    area: "Staff",
    name: "See and set salaries (never on a login in simple mode)",
    needs: "team",
  },

  properties: { area: "Setup", name: "Add properties, and open and change all of them" },
  settings: { area: "Setup", name: "Change extras, taxes and invoice details" },
  logins: {
    area: "Setup",
    name: "Make and remove logins, for groups that can’t do more than they can",
  },
} satisfies Record<string, About>;

export type Permission = keyof typeof LIST;
export const PERMISSIONS = LIST as Record<Permission, About & { needs?: Permission }>;
export const ALL_PERMISSIONS = Object.keys(LIST) as Permission[];

/**
 * What only the first property has: the villa, and what needs the website or its email address.
 * Nobody can do these at another property, the owner neither, so their pages don't show there.
 */
const ONLY_AT_FIRST: Permission[] = [
  "villa-bookings",
  "villa-refunds",
  "villa-dates",
  "villa-rates",
  "villa-stock",
  "messages",
  "emails",
  "discounts",
  "ads",
  "properties",
];
const existsHere = (p: Permission) => isFirst() || !ONLY_AT_FIRST.includes(p);

/** The permissions by area, for the page where the owner ticks them. */
export const readAreas = () =>
  [...new Set(ALL_PERMISSIONS.map((p) => PERMISSIONS[p].area))]
    .map((name) => ({
      name,
      permissions: ALL_PERMISSIONS.filter((p) => PERMISSIONS[p].area === name && existsHere(p)),
    }))
    .filter((area) => area.permissions.length > 0);

/** Adds what each one is no use without, and drops what we don’t know or don’t have here. */
export function complete(chosen: readonly string[]): Permission[] {
  const all = new Set<string>(chosen);
  // A set also goes through what is added on the way.
  for (const p of all) {
    const needs = PERMISSIONS[p as Permission]?.needs;
    if (needs) all.add(needs);
  }
  return ALL_PERMISSIONS.filter((p) => all.has(p) && existsHere(p));
}
