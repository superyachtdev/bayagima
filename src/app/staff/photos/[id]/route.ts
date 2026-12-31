import { requireStaff } from "../../session";
import { getDb } from "@/db";
import type { Permission } from "@/lib/permissions";
import { readAnyPhoto, type PhotoKind } from "@/lib/photos";

const NEEDS: Record<PhotoKind, Permission> = {
  booking: "check-in",
  cleaning: "housekeeping",
  found: "repairs",
};

export async function GET(_: Request, { params }: RouteContext<"/staff/photos/[id]">) {
  const who = await requireStaff("check-in", "housekeeping", "repairs");
  const photo = await readAnyPhoto(getDb(), Number((await params).id) || 0);
  if (!photo || !who.can.includes(NEEDS[photo.kind])) {
    return new Response("Not found", { status: 404 });
  }
  return new Response(new Uint8Array(photo.jpeg), {
    // Papers of a guest can be deleted, so browsers don't keep them.
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": photo.kind === "booking" ? "no-store" : "private, max-age=86400",
    },
  });
}
