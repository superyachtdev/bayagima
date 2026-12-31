import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { translations } from "@/db/schema";

export type Translation = typeof translations.$inferSelect;

export async function readWords(db: Db, language: string): Promise<Record<string, string>> {
  const rows = await db.select().from(translations).where(eq(translations.language, language));
  return Object.fromEntries(rows.map((r) => [r.source, r.text]));
}

/** Which of these texts have no translation yet. */
export async function missingWords(db: Db, language: string, sources: string[]): Promise<string[]> {
  const known = await db
    .select({ source: translations.source })
    .from(translations)
    .where(
      and(
        eq(translations.language, language),
        sql`${translations.source} in (select value from json_each(${JSON.stringify(sources)}))`,
      ),
    );
  const have = new Set(known.map((k) => k.source));
  return sources.filter((s) => !have.has(s));
}

/** Saves what the AI made. What a person wrote stays. */
export async function saveWords(db: Db, language: string, words: Map<string, string>): Promise<void> {
  if (words.size === 0) return;
  const list = JSON.stringify([...words].map(([source, text]) => ({ source, text })));
  await db.run(sql`insert into ${translations} (language, source, text, checked)
    select ${language}, json_extract(value, '$.source'), json_extract(value, '$.text'), 0
    from json_each(${list}) where true
    on conflict (language, source) do update set text = excluded.text where checked = 0`);
}

/** A correction by a person. Empty goes back to English. */
export const correctWords = (db: Db, language: string, source: string, text: string) =>
  db
    .update(translations)
    .set({ text: text || source, checked: true })
    .where(and(eq(translations.language, language), eq(translations.source, source)));

export const countWords = async (db: Db, languages: string[]) =>
  new Map(
    (languages.length === 0
      ? []
      : await db
          .select({ language: translations.language, count: sql<number>`count(*)` })
          .from(translations)
          .where(inArray(translations.language, languages))
          .groupBy(translations.language)
    ).map((r) => [r.language, r.count]),
  );

export const findWords = (db: Db, language: string, search: string) =>
  db
    .select()
    .from(translations)
    .where(
      and(
        eq(translations.language, language),
        search
          ? sql`(instr(lower(${translations.source}), lower(${search})) or instr(lower(${translations.text}), lower(${search})))`
          : undefined,
      ),
    )
    .orderBy(asc(translations.source))
    .limit(60);
