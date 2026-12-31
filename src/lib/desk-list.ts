import "server-only";
import type { Db } from "@/db";
import { owedOf, readExtras } from "./bills";
import { addDays, formatDay, todayInSriLanka, type Day, leavesOn } from "./dates";
import { guestsInHouse, readDay, specialDays, staysBetween, type StayInRoom } from "./front-desk";
import { HOTEL } from "./hotel";
import type { HotelSettings } from "./hotel-settings";
import { readRoomsToday } from "./housekeeping";
import { readRoomTypes } from "./rate-store";
import { money, quote, stayLength } from "./rates";
import { place, zoneName } from "@/lib/place";

/** How far ahead the list looks for arrivals. */
const DAYS = 4;

/**
 * Everything the front desk needs when the internet or this system is down. The browser of the
 * desk keeps a copy, see `public/staff/sw.js`. There are no passport details on it.
 */
export async function readDeskList(db: Db, now = new Date()) {
  const today = todayInSriLanka(now);
  // Not one batch, because that mixes up columns that have the same name in two tables.
  const [inHouse, coming, day, rooms, extras, rates] = await Promise.all([
    guestsInHouse(db, today),
    staysBetween(db, { start: today, end: addDays(today, DAYS) }),
    readDay(db, today),
    readRoomsToday(db, today),
    readExtras(db),
    readRoomTypes(db, HOTEL),
  ]);
  return {
    now,
    today,
    inHouse,
    arriving: coming.filter(
      (s) =>
        s.booking.status === "confirmed" &&
        !s.booking.arrivedAt &&
        // Someone who changes rooms on the way arrives once, or in their room of today if late.
        (s.booking.startsOn < today ? s.from <= today && today < s.until : s.from === s.booking.startsOn),
    ),
    /** They have left, and still owe us something or we owe them. */
    leftOwing: day.owing.filter((s) => s.booking.leftAt),
    rooms: rooms.map((r) => ({
      ...r,
      /** When the room is needed next. That is today for a guest who should have come already. */
      next: coming
        .filter((s) => s.room.id === r.room.id && s.until > today && !s.booking.arrivedAt)
        .map((s) => (s.from < today ? today : s.from))
        .sort()[0] as Day | undefined,
    })),
    extras,
    currency: rates[0]?.rates.currency ?? "usd",
    tonight: rates.map(({ room, rates: r }) => ({
      name: room.name,
      price: money(quote(r, today, addDays(today, 1)).totalCents, r.currency),
    })),
  };
}
export type DeskList = Awaited<ReturnType<typeof readDeskList>>;

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\r?\n/g, "<br>");
const short = (day: Day) => formatDay(day, { weekday: "short", day: "numeric", month: "short" });

/** Where `sw.js` writes that this is a saved copy. */
export const OFFLINE_MARK = "<!--offline-->";

/** The list as one complete page, with nothing to load, so that it opens and prints by itself. */
export function deskListPage(list: DeskList, settings: Pick<HotelSettings, "outagePerson">): string {
  const table = (head: string[], rows: string[][], none: string) =>
    rows.length === 0
      ? `<p>${none}</p>`
      : `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows
          .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`)
          .join("")}</tbody></table>`;
  const empty = (head: string[], count: number) =>
    `<table class="fill"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${`<tr>${"<td></td>".repeat(head.length)}</tr>`.repeat(count)}</tbody></table>`;
  const toPay = ({ booking: b }: StayInRoom) => {
    const owed = owedOf(b);
    if (owed === 0) return "Paid";
    return owed > 0 ? `<b>${money(owed, b.currency)}</b>` : `We owe ${money(-owed, b.currency)}`;
  };
  const who = (s: StayInRoom) =>
    [
      `<b>${escape(s.booking.name)}</b>`,
      escape([s.booking.reference, s.booking.phone].filter(Boolean).join(", ")),
    ].join("<br>");
  const guests = ({ booking: b }: StayInRoom) =>
    `${b.adults}${b.children > 0 ? ` + ${b.children} ${b.children === 1 ? "child" : "children"}` : ""}`;
  const know = (s: StayInRoom) =>
    [
      s.allergies && `<b>Allergies: ${escape(s.allergies)}</b>`,
      ...specialDays(s),
      s.booking.arrivalTime && !s.booking.arrivedAt && `Arrives: ${escape(s.booking.arrivalTime)}`,
      s.booking.note && escape(s.booking.note),
    ]
      .filter(Boolean)
      .join("<br>");
  const saved = list.now.toLocaleString("en-GB", {
    timeZone: place().timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
  const call = settings.outagePerson
    ? `Call ${escape(settings.outagePerson)}.`
    : "Nobody is named to call yet. A manager can add someone under Settings.";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Desk list, ${escape(saved)}</title>
<style>
body{font:14px/1.45 system-ui,sans-serif;color:#141a17;max-width:1000px;margin:0 auto;padding:20px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:17px;margin:26px 0 6px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:6px 8px 6px 0;border-bottom:1px solid #c9cfc9}
th{font-size:12px;color:#56605b}.fill td{height:26px;border:1px solid #c9cfc9}.fill th{padding-left:6px}
.down{background:#8a2c1b;color:#fff;padding:12px 16px;border-radius:8px}.down a{color:#fff}
.wide{overflow-x:auto}ol{padding-left:20px}
@media print{body{padding:0;font-size:11px}.no-print{display:none}tr{break-inside:avoid}.paper{break-before:page}thead{display:table-header-group}}
</style>
</head>
<body>
${OFFLINE_MARK}
<p class="no-print"><a href="/staff/today">Back to Today</a> · Print this with Ctrl P, or Command P on a Mac</p>
<h1>Desk list</h1>
<p>As it was on <b>${escape(saved)}</b>, ${zoneName()}.</p>

<h2>In the hotel (${list.inHouse.length})</h2>
<div class="wide">${table(
    ["Room", "Guest", "People", "Leaves", "To pay", "Good to know"],
    list.inHouse.map((s) => [
      `<b>${escape(s.room.name)}</b>`,
      who(s),
      guests(s),
      short(leavesOn(s.booking)),
      toPay(s),
      know(s),
    ]),
    "Nobody is checked in.",
  )}</div>

<h2>Arriving, today and the next ${DAYS - 1} days (${list.arriving.length})</h2>
<div class="wide">${table(
    ["Day", "Room", "Guest", "People", "Stay", "To pay", "Good to know"],
    list.arriving.map((s) => [
      s.booking.startsOn < list.today
        ? `<b>Since ${short(s.booking.startsOn)}</b>`
        : short(s.booking.startsOn),
      `<b>${escape(s.room.name)}</b><br>${escape(s.type)}`,
      who(s),
      guests(s),
      `${stayLength(s.booking)}, to ${short(leavesOn(s.booking))}`,
      toPay(s),
      know(s),
    ]),
    "Nobody arrives.",
  )}</div>

<h2>Rooms</h2>
<div class="wide">${table(
    ["Room", "Type", "Now", "Cleaning", "Needed again"],
    list.rooms.map((r) => [
      `<b>${escape(r.room.name)}</b>`,
      escape(r.type),
      [
        r.closed ? "Closed" : r.hasGuest ? "Guest in it" : "Empty",
        r.leavesToday && "leaves today",
        r.arrivesToday && "guest arrives today",
      ]
        .filter(Boolean)
        .join(", "),
      `${r.cleaning[0].toUpperCase()}${r.cleaning.slice(1)}${r.repairs > 0 ? `, ${r.repairs} to repair` : ""}`,
      r.next ? short(r.next) : `Not before ${short(addDays(list.today, DAYS))}`,
    ]),
    "There are no rooms.",
  )}</div>
<p>Tonight’s prices: ${list.tonight.map((t) => `${escape(t.name)} ${t.price}`).join(", ") || "none set"}.</p>
<p>Extras: ${list.extras.map((e) => `${escape(e.name)} ${money(e.cents, list.currency)}`).join(", ") || "none set"}.</p>

${
  list.leftOwing.length > 0
    ? `<h2>Left with an open bill</h2>${table(
        ["Guest", "Left on", "To pay"],
        list.leftOwing.map((s) => [who(s), short(leavesOn(s.booking)), toPay(s)]),
        "",
      )}`
    : ""
}

<section class="paper">
<h2>When the internet or the backend is down</h2>
<ol>
<li>${call}</li>
<li>Try a phone’s own internet first. The backend works on a phone, at the same address.</li>
<li>Work from this list, and write down everything below as it happens, with the time.</li>
<li>Only give a new guest a room that is empty above, and only for nights before it is needed again. The website may still be selling rooms. If this lasts, ask the person above to open Rates on a phone and turn off “Take bookings on the website”.</li>
<li>Copy the passports of new guests on paper, and lock the copies away.</li>
<li>Take cards on the card machine if it has its own connection. If not, write down what they owe and how to reach them. Never write down a card number.</li>
<li>When it is back, enter everything from the top down, and tick each line. New bookings come first, then check-ins, extras, payments and check-outs. Close the day only after that.</li>
</ol>
<h2>Guests who came, left or moved</h2>
${empty(["Time", "Guest", "Room", "What happened", "Nights", "Entered"], 10)}
<h2>Extras and orders</h2>
${empty(["Time", "Room", "What", "Amount", "By", "Entered"], 14)}
<h2>Money</h2>
${empty(["Time", "Guest or room", "Amount", "Card machine", "By", "Entered"], 10)}
</section>
</body>
</html>`;
}
