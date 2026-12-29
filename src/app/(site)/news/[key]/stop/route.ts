import { getDb } from "@/db";
import { stopByKey } from "@/lib/news";

/** For the button that mail programs show themselves, which posts here without opening a page. */
export async function POST(_: Request, { params }: RouteContext<"/news/[key]/stop">) {
  await stopByKey(getDb(), (await params).key);
  return new Response("You won't get these any more");
}
