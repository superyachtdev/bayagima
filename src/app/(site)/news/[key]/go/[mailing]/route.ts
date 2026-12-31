import { getDb } from "@/db";
import { openNews } from "@/lib/news";
import { siteUrl } from "@/lib/site-url";

/** The button in our news. We note that it was used, and go on to the hotel. */
export async function GET(_: Request, { params }: RouteContext<"/news/[key]/go/[mailing]">) {
  const { key, mailing } = await params;
  const code = await openNews(getDb(), key, Number(mailing) || 0);
  const url = await siteUrl();
  return new Response(null, {
    status: 302,
    headers: {
      Location: code ? `${url}/reserve/hotel?offer=${encodeURIComponent(code)}` : `${url}/hotel`,
      "Cache-Control": "no-store",
    },
  });
}
