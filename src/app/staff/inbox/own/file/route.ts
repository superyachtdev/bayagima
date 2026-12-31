import type { NextRequest } from "next/server";
import { requireOwnLogin } from "../../../session";
import { getDb } from "@/db";
import { attached } from "@/lib/mail-letter";
import { isBox, readMail, readOwnMailbox } from "@/lib/own-mail";

/** A file from an email. Always saved, never opened as a page of ours. */
export async function GET(request: NextRequest) {
  const who = await requireOwnLogin();
  const mine = await readOwnMailbox(getDb(), who.id);
  const query = request.nextUrl.searchParams;
  const [box, id, number] = [query.get("box"), query.get("id") ?? "", query.get("file") ?? ""];
  const gone = new Response("This file is not there any more.", { status: 404 });
  if (!mine || !isBox(box) || !/^\d{1,10}$/.test(id) || !/^\d{1,3}$/.test(number)) return gone;
  const file = (await readMail(mine, box, Number(id)).catch(() => null))?.files[Number(number)];
  if (!file) return gone;
  return new Response(new Uint8Array(file.content), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": attached(file.name),
      "Cache-Control": "no-store",
    },
  });
}
