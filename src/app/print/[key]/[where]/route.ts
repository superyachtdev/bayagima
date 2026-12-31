import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { readSettings } from "@/lib/hotel-settings";
import { markPrinted, nextTicket } from "@/lib/tickets";

/**
 * For the ticket printers. It follows Star's CloudPRNT: the printer asks (POST), fetches the
 * ticket (GET), and says that it is printed (DELETE).
 */
type Context = RouteContext<"/print/[key]/[where]">;
const gone = () => new Response("Not found", { status: 404 });

async function open({ params }: Context) {
  const { key, where } = await params;
  const kind = where === "kitchen" ? "food" : where === "bar" ? "drinks" : null;
  const db = getDb();
  const { printKey } = await readSettings(db);
  const [a, b] = [Buffer.from(key), Buffer.from(printKey)];
  if (!kind || !printKey || a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return { db, kind } as const;
}

export async function POST(_: Request, context: Context) {
  const at = await open(context);
  if (!at) return gone();
  const ticket = await nextTicket(at.db, at.kind);
  return Response.json(
    ticket
      ? { jobReady: true, mediaTypes: ["text/plain"], jobToken: ticket.id }
      : { jobReady: false },
  );
}

export async function GET(request: Request, context: Context) {
  const at = await open(context);
  const ticket = at && (await nextTicket(at.db, at.kind));
  const token = new URL(request.url).searchParams.get("token");
  // What was made or cancelled a moment ago no longer needs a ticket.
  if (!ticket || (token && token !== ticket.id)) return gone();
  return new Response(ticket.text, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Star-Cut": "full; feed=true",
      "X-Star-Buzzerstartpattern": "1",
    },
  });
}

export async function DELETE(request: Request, context: Context) {
  const at = await open(context);
  if (!at) return gone();
  const { searchParams } = new URL(request.url);
  const token = searchParams.get("token");
  // Out of paper and the like: it asks again.
  if (token && /^2/.test(searchParams.get("code") ?? "")) await markPrinted(at.db, token, at.kind);
  return new Response(null, { status: 200 });
}
