import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { menuItems, menuPhotos } from "@/db/schema";
import { readSettings } from "@/lib/hotel-settings";

/** The photos of what is on the menu for guests, and of nothing else. */
export async function GET(_: Request, { params }: RouteContext<"/menu/photo/[id]">) {
  const db = getDb();
  const [{ guestMenu }, [found]] = await Promise.all([
    readSettings(db),
    db
      .select({ jpeg: menuPhotos.jpeg })
      .from(menuPhotos)
      .innerJoin(menuItems, eq(menuItems.id, menuPhotos.menuItemId))
      .where(
        and(
          eq(menuItems.id, Number((await params).id) || 0),
          eq(menuItems.active, true),
          eq(menuItems.propertyId, "hotel"),
        ),
      ),
  ]);
  if (!found || guestMenu === "off") return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(found.jpeg), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable" },
  });
}
