import { requireStaff } from "../../../session";
import { getDb } from "@/db";
import { readPhoto } from "@/lib/housekeeping";

export async function GET(_: Request, { params }: RouteContext<"/staff/repairs/photo/[id]">) {
  await requireStaff("housekeeping");
  const photo = await readPhoto(getDb(), Number((await params).id) || 0);
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(photo), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" },
  });
}
