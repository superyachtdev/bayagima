import { requireStaff } from "../../../session";
import { getDb } from "@/db";
import { readMenuPhoto } from "@/lib/orders";

export async function GET(_: Request, { params }: RouteContext<"/staff/orders/photo/[id]">) {
  await requireStaff("orders");
  const photo = await readMenuPhoto(getDb(), Number((await params).id) || 0);
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(photo), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=31536000, immutable" },
  });
}
