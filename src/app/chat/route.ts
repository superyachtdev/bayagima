import { getCloudflareContext } from "@opennextjs/cloudflare";
import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { getDb, type Db } from "@/db";
import { makeNotice, sendNotice } from "@/lib/chat-notices";
import {
  askQuestion, leaveChat, openChat, QUESTION_SECONDS, readQuestion, readVisit, VISIT_SECONDS,
} from "@/lib/guest-chat";
import { LONGEST, readTalk, writeAsVisitor, writeFromPage } from "@/lib/inbox";
import { withinLimit } from "@/lib/limits";
import { siteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/** What the chat behind "Message us" asks for. The browser never learns the id of the booking. */

const COOKIE = "chat";
const Ask = z.discriminatedUnion("do", [
  z.object({ do: z.literal("open"), email: z.string().max(200), reference: z.string().max(40) }),
  z.object({
    do: z.literal("ask"),
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().max(200).pipe(z.email()),
    text: z.string().trim().min(1).max(LONGEST),
    /** People never see this field. Bots fill it in. */
    website: z.string().max(0),
  }),
  z.object({ do: z.literal("send"), text: z.string().trim().min(1).max(LONGEST) }),
  z.object({ do: z.literal("leave") }),
]);

const answer = (said: object) =>
  Response.json(said, { headers: { "Cache-Control": "private, no-store" } });

/** The chat that this browser has open: about a booking, or a question without one. */
async function readOpen(db: Db, token: string | undefined) {
  const visit = await readVisit(db, token);
  if (visit) return { channel: "page" as const, address: visit.id, reference: visit.reference };
  const question = await readQuestion(db, token);
  return question && { channel: "visitor" as const, reference: null, ...question };
}

async function show(db: Db, token: string | undefined) {
  const open = await readOpen(db, token);
  if (!open) return { talk: null };
  const list = await readTalk(db, open.channel, open.address);
  return {
    talk: {
      reference: open.reference,
      list: list.map((m) => ({ id: m.id, isOurs: m.who !== "", text: m.text, at: m.at.getTime() })),
    },
  };
}

async function tellUs(db: Db, channel: "page" | "visitor", address: string) {
  const notice = await makeNotice(db, channel, address, await siteUrl());
  after(() => sendNotice(notice));
}

export async function GET() {
  return answer(await show(getDb(), (await cookies()).get(COOKIE)?.value));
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

  if (data.do === "open" || data.do === "ask") {
    const ip = (await headers()).get("cf-connecting-ip") ?? "unknown";
    const opened: "wrong" | "locked" | { token: string; address?: string } =
      data.do === "open" ? await openChat(db, data, ip) : await askQuestion(db, data, ip);
    if (typeof opened === "string") return answer({ problem: opened });
    jar.set(COOKIE, opened.token, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      path: "/chat",
      maxAge: data.do === "open" ? VISIT_SECONDS : QUESTION_SECONDS,
    });
    if (opened.address) await tellUs(db, "visitor", opened.address);
    return answer(await show(db, opened.token));
  }

  const open = await readOpen(db, token);
  if (!open) return answer({ talk: null });
  const sent =
    open.channel === "page"
      ? await writeFromPage(db, open.address, data.text)
      : await writeAsVisitor(db, open, data.text);
  if (sent) await tellUs(db, open.channel, open.address);
  return answer({ ...(await show(db, token)), ...(sent ? {} : { problem: "full" }) });
}
