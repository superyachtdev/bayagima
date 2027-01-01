import { cookies } from "next/headers";
import { currentDirector, rememberPlace, SESSION_COOKIE } from "../../session";
import { getMainDb, openDb } from "@/db";
import { FIRST } from "@/lib/place";
import { readPlaces, readSpares, visit } from "@/lib/properties";

/**
 * Goes to another property. It is an address and not a server action, so that the browser loads
 * the whole page again and keeps nothing from the property before.
 */
export async function POST(request: Request) {
  const go = (path: string) => new Response(null, { status: 303, headers: { Location: path } });
  const director = await currentDirector();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!director || !token) return go("/staff/sign-in");

  const slot = String((await request.formData()).get("slot"));
  const place = (await readPlaces(getMainDb())).find((p) => p.slot === slot);
  if (!place) return go("/staff/properties");
  if (slot !== FIRST.slot) {
    const database = readSpares().get(slot);
    if (!database || !(await visit(openDb(database), director, token))) {
      return go("/staff/properties?taken=1");
    }
  }
  await rememberPlace(place);
  return go("/staff/today");
}
