"use server";

import { z } from "zod";
import { no, yes, type Result } from "../../forms";
import { requireStaff } from "../../session";
import { getDb } from "@/db";
import { readGoogleTag } from "@/lib/ad-tags";
import { translateAll } from "@/lib/ai-text";
import { saveSettings } from "@/lib/hotel-settings";
import { log } from "@/lib/staff";
import { correctWords, missingWords, saveWords } from "@/lib/translations";
import { asKey, isWords, LANGUAGES } from "@/lib/words";

/** The website in other languages, and tags for ads. */

const Language = z.string().refine((code) => Object.hasOwn(LANGUAGES, code));

export async function saveLanguages(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("settings");
  const languages = z.array(Language).max(12).safeParse(form.getAll("language"));
  if (!languages.success) return no("Please open this page again.");
  await saveSettings(getDb(), { languages: languages.data });
  await log(getDb(), who, "Changed the languages of the website");
  return yes("Saved. Guests see it within ten minutes.");
}

/** Which texts of the website still need this language. */
export async function findMissing(language: string, texts: string[]): Promise<string[]> {
  await requireStaff("settings");
  if (!Language.safeParse(language).success) return [];
  const sources = z.array(z.string().max(1500)).max(3000).parse(texts).filter((t) => asKeyIs(t) && isWords(t));
  return missingWords(getDb(), language, [...new Set(sources)]);
}
/** Marks for numbers are in it already, so nothing is left to replace but those. */
const asKeyIs = (text: string) => asKey(text.replace(/#\d+/g, "")).numbers.length === 0;

/** Translates a few. Gives back how many came through. */
export async function translateSome(language: string, texts: string[]): Promise<number | null> {
  await requireStaff("settings");
  const known = Language.safeParse(language);
  const sources = z.array(z.string().min(1).max(1500)).max(30).safeParse(texts);
  if (!known.success || !sources.success) return null;
  try {
    const words = await translateAll(sources.data, LANGUAGES[language].name);
    await saveWords(getDb(), language, words);
    return words.size;
  } catch (error) {
    console.error("No translation:", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

export async function correct(_: Result, form: FormData): Promise<Result> {
  await requireStaff("settings");
  const input = z
    .object({ language: Language, source: z.string().min(1).max(1500), text: z.string().trim().max(3000) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("That is too long.");
  const { language, source, text } = input.data;
  const marks = (t: string) => (t.match(/#\d+/g) ?? []).sort().join();
  if (text && marks(text) !== marks(source)) {
    return no("Please keep the marks such as #1. They stand for numbers.");
  }
  await correctWords(getDb(), language, source, text);
  return yes("Saved.");
}

export async function saveTags(_: Result, form: FormData): Promise<Result> {
  const who = await requireStaff("settings");
  const input = z
    .object({
      googleTag: z.string().max(2000),
      adsLabel: z.string().max(2000),
      metaPixel: z.string().trim().regex(/^(\d{8,20})?$/),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Meta’s id is only numbers.");
  const google = readGoogleTag(input.data.googleTag, input.data.adsLabel);
  if (typeof google === "string") return no(google);
  await saveSettings(getDb(), { ...google, metaPixel: input.data.metaPixel });
  await log(getDb(), who, "Changed the tags for ads");
  return yes(
    google.googleTag.startsWith("AW-") && !google.adsLabel
      ? "Saved. Google Ads counts bookings once you add the label too."
      : "Saved. It counts within ten minutes, for visitors who say yes.",
  );
}
