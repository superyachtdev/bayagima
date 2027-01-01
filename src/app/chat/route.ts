import { getCloudflareContext } from "@opennextjs/cloudflare";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { getDb, type Db } from "@/db";
import { leaveChat, openChat, readVisit, VISIT_SECONDS } from "@/lib/guest-chat";
import { LONGEST, readFromPage, writeFromPage } from "@/lib/inbox";
import { withinLimit } from "@/lib/limits";

export const dynamic = "force-dynamic";

/** What the chat behind "Message us" asks for. The browser never learns the id of the booking. */

const COOKIE = "chat";
const Ask = z.discriminatedUnion("do", [
  z.object({ do: z.literal("open"), email: z.string().max(200), reference: z.string().max(40) }),
  z.object({ do: z.literal("send"), text: z.string().trim().min(1).max(LONGEST) }),
  z.object({ do: z.literal("leave") }),
]);

const answer = (said: object) =>
  Response.json(said, { headers: { "Cache-Control": "private, no-store" } });

async function readTalk(db: Db, token: string | undefined) {
  const visit = await readVisit(db, token);
  if (!visit) return { talk: null };
  const list = await readFromPage(db, visit.id);
  return {
    talk: {
      reference: visit.reference,
      list: list.map((m) => ({ id: m.id, isOurs: m.who !== "", text: m.text, at: m.at.getTime() })),
    },
  };
}

export async function GET() {
  return answer(await readTalk(getDb(), (await cookies()).get(COOKIE)?.value));
}

export async function POST(request: Request) {
  // A form on another website can't send this type.
  const isJson = request.headers.get("content-type")?.startsWith("application/json");
  const ask = isJson ? Ask.safeParse(await request.json().catch(() => null)) : null;
  if (!ask?.success) return new Response(null, { status: 400 });
  const db = getDb();
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  const { data } = ask;

  if (data.do === "leave") {
    if (token) await leaveChat(db, token);
    jar.delete({ name: COOKIE, path: "/chat" });
    return answer({ talk: null });
  }
  if (!(await withinLimit(getCloudflareContext().env.CODE_LIMIT))) return answer({ problem: "busy" });

  if (data.do === "open") {
    const ip = (await headers()).get("cf-connecting-ip") ?? "unknown";
    const opened = await openChat(db, data, ip);
    if (typeof opened === "string") return answer({ problem: opened });
    jar.set(COOKIE, opened.token, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      path: "/chat",
      maxAge: VISIT_SECONDS,
    });
    return answer(await readTalk(db, opened.token));
  }

  const visit = await readVisit(db, token);
  if (!visit) return answer({ talk: null });
  const sent = await writeFromPage(db, visit.id, data.text);
  return answer({ ...(await readTalk(db, token)), ...(sent ? {} : { problem: "full" }) });
}
