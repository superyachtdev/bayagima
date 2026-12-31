import "server-only";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { photos } from "@/db/schema";

export type PhotoKind = (typeof photos.$inferSelect)["kind"];

export const addPhoto = (
  db: Db,
  photo: { kind: PhotoKind; ref: string | number; name?: string; who: string; jpeg: Buffer },
  now = new Date(),
) => db.insert(photos).values({ ...photo, ref: String(photo.ref), at: now });

/** The photos of one thing, without the pictures themselves. */
export const listPhotos = (db: Db, kind: PhotoKind, ref: string) =>
  db
    .select({ id: photos.id, name: photos.name, at: photos.at, who: photos.who })
    .from(photos)
    .where(and(eq(photos.kind, kind), eq(photos.ref, ref)))
    .orderBy(asc(photos.id));

export async function readAnyPhoto(db: Db, id: number) {
  const [photo] = await db.select().from(photos).where(eq(photos.id, id));
  return photo ?? null;
}

export async function removePhoto(db: Db, kind: PhotoKind, ref: string, id: number) {
  const gone = await db
    .delete(photos)
    .where(and(eq(photos.id, id), eq(photos.kind, kind), eq(photos.ref, ref)))
    .returning({ id: photos.id });
  return gone.length > 0;
}
