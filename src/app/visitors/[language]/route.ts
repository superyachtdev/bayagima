import { getDb } from "@/db";
import { readSettings } from "@/lib/hotel-settings";
import { readWords } from "@/lib/translations";

/** The website in one language, as a list of texts and their translations. */
export async function GET(_: Request, { params }: RouteContext<"/visitors/[language]">) {
  const { language } = await params;
  const db = getDb();
  if (!(await readSettings(db)).languages.includes(language)) return Response.json({}, { status: 404 });
  return Response.json(await readWords(db, language), {
    headers: { "Cache-Control": "public, max-age=600" },
  });
}
