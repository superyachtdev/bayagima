import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireOwnLogin } from "../../../session";
import { getDb } from "@/db";
import { LARGEST_FILES, readOwnMailbox, sendMail } from "@/lib/own-mail";

const People = z
  .string()
  .max(2000)
  .transform((typed) =>
    typed
      .split(/[,;\n]/)
      // "Ana <ana@x.com>" is fine too.
      .map((one) => (/<([^<>]+)>\s*$/.exec(one)?.[1] ?? one).trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.email()).max(20));

const say = (ok: boolean, message: string) => Response.json({ ok, message });

/** Sends an email from the mailbox of whoever signed in. */
export async function POST(request: NextRequest) {
  const who = await requireOwnLogin();
  // An action checks this by itself, a route does not.
  if (request.headers.get("sec-fetch-site") !== "same-origin") return new Response(null, { status: 403 });
  // The words and the wrapping of a form take a little room too.
  if (Number(request.headers.get("content-length") ?? 0) > LARGEST_FILES * 1.1) return say(false, "The files are too large together.");
  const mine = await readOwnMailbox(getDb(), who.id);
  if (!mine) return say(false, "Please connect your mailbox first.");
  const form = await request.formData();
  const to = People.safeParse(form.get("to"));
  const cc = People.safeParse(form.get("cc") ?? "");
  if (!to.success || !cc.success || to.data.length === 0) {
    return say(false, "Please check the email addresses. Put a comma between them.");
  }
  const words = z
    .object({
      subject: z.string().trim().max(300),
      text: z.string().max(100_000).refine((text) => text.trim() !== ""),
      answers: z.union([z.literal(""), z.string().regex(/^<[^<>\s]{1,900}>$/)]),
    })
    .safeParse({ subject: form.get("subject"), text: form.get("text"), answers: form.get("answers") });
  if (!words.success) return say(false, "Please write something first.");
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.reduce((sum, f) => sum + f.size, 0) > LARGEST_FILES) return say(false, "The files are too large together.");
  try {
    const kept = await sendMail(mine, {
      to: to.data,
      cc: cc.data,
      ...words.data,
      answers: words.data.answers || null,
      files: await Promise.all(
        files.map(async (f) => ({ name: f.name.slice(0, 200), type: f.type, content: new Uint8Array(await f.arrayBuffer()) })),
      ),
    });
    return say(true, kept ? "Sent." : "Sent, but there is no copy in your Sent folder.");
  } catch (error) {
    return say(false, `It was not sent: ${error instanceof Error ? error.message : "unknown"}`);
  }
}
