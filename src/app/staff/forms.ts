import "server-only";
import { refresh } from "next/cache";
import { z } from "zod";
import { inReadersWords } from "@/components/simple/answers";
import { addDays } from "@/lib/dates";
import { isJpeg, LARGEST_PHOTO } from "@/lib/housekeeping";

/** What the staff forms have in common: how they answer, and how they read what people type. */

export type Result = { ok: boolean; message: string } | null;
export const no = (message: string): Result => ({ ok: false, message: inReadersWords(message) });
export const yes = (message: string): Result => {
  refresh();
  return { ok: true, message: inReadersWords(message) };
};

export const Id = z.coerce.number().int().positive();
/** "1,039", "1039.50" or "Rs 1,500" typed by a person, as cents. */
export const Money = z
  .string()
  .trim()
  .transform((value) => value.replace(/lkr|rs\.?|[$,\s]/gi, ""))
  .pipe(z.string().regex(/^\d{1,6}(\.\d{1,2})?$/))
  .transform((value) => Math.round(Number(value) * 100));
export const Price = Money.refine((cents) => cents >= 100);
export const Nights = z.coerce.number().int().min(1).max(60);
/** The first and the last night, as people choose them. We store the morning after instead. */
export const Period = z
  .object({ first: z.iso.date(), last: z.iso.date() })
  .refine((p) => p.first <= p.last)
  .transform((p) => ({ start: p.first, end: addDays(p.last, 1) }));
const JPEG = "data:image/jpeg;base64,";
/** What `PhotoField` sends: a photo, null if there is none, or undefined if it can't be used. */
export const Photo = z
  .string()
  .default("")
  .transform((sent) => {
    if (!sent) return null;
    if (sent.length > Math.ceil((LARGEST_PHOTO * 4) / 3) + JPEG.length) return undefined;
    const jpeg = sent.startsWith(JPEG) ? Buffer.from(sent.slice(JPEG.length), "base64") : null;
    return jpeg && isJpeg(jpeg) ? jpeg : undefined;
  });
/** Like "2027-01". */
export const Month = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/);
