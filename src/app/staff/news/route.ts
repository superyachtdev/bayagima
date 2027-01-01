import { currentStaff } from "../session";
import { getDb } from "@/db";
import { readSiteProblems } from "@/lib/channels";
import { todayInSriLanka } from "@/lib/dates";
import { readOpenDisputes, needsAnswer } from "@/lib/disputes";
import { countWaiting } from "@/lib/inbox";
import { readJobs } from "@/lib/jobs";
import { readFromPhones } from "@/lib/phone-orders";
import { findBookings } from "@/lib/front-desk";
import { place } from "@/lib/place";

/** What a note on a staff phone says. The phone asks for it after our knock, see `public/staff/sw.js`. */
export async function GET() {
  const who = await currentStaff();
  if (!who) return new Response("Please sign in", { status: 401 });
  const db = getDb();
  const may = who.can;
  const [messages, jobs, orders, problems, disputes, latest] = await Promise.all([
    may.includes("messages") ? countWaiting(db) : 0,
    may.includes("bookings") ? readJobs(db, todayInSriLanka()) : null,
    may.includes("orders") ? readFromPhones(db) : [],
    may.includes("book") ? readSiteProblems(db) : [],
    may.includes("hotel-refunds") ? readOpenDisputes(db) : [],
    may.includes("bookings") ? findBookings(db, { limit: 1 }) : [],
  ]);
  const count = (n: number, one: string, many: string) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : []);
  const asked = jobs?.open.filter((j) => j.job.bookingId).length ?? 0;
  const [last] = latest;
  const isNew = last && Date.now() - last.booking.createdAt.getTime() < 60 * 60_000;
  const lines = [
    { text: count(orders.length, "table wants to order", "tables want to order"), url: "/staff/orders" },
    { text: count(asked, "guest asks for something", "guests ask for something"), url: "/staff/today" },
    { text: count(messages, "message to answer", "messages to answer"), url: "/staff/guests/messages" },
    { text: count(problems.length, "booking to sort out", "bookings to sort out"), url: "/staff/today" },
    {
      text: count(disputes.filter((d) => needsAnswer(d.dispute)).length, "payment in dispute", "payments in dispute"),
      url: "/staff/today",
    },
    // No names, because a note shows on a locked phone.
    { text: isNew ? ["A new booking came in"] : [], url: isNew ? `/staff/bookings/${last.booking.id}` : "" },
  ].filter((l) => l.text.length > 0);
  return Response.json(
    {
      title: place().name,
      body: lines.flatMap((l) => l.text).join(", ") || "Something new is waiting.",
      url: lines[0]?.url ?? "/staff",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
