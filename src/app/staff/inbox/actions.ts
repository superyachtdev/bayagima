"use server";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Id, no, yes, type Result } from "../forms";
import { requireOwnLogin } from "../session";
import { getDb } from "@/db";
import { changeMail, connectMailbox, forgetMailbox, isBox, readOwnMailbox, whatWentWrong } from "@/lib/own-mail";
import { withinLimit } from "@/lib/limits";
import { log } from "@/lib/staff";

/** What people do with their own mailbox. The log says that it was connected, and nothing else. */

export async function connectOwn(_: Result, form: FormData): Promise<Result> {
  const who = await requireOwnLogin();
  if (!(await withinLimit(getCloudflareContext().env.SIGN_IN_LIMIT))) return no("Too many tries. Please wait a minute.");
  const input = z
    .object({
      user: z.string().trim().toLowerCase().max(200).pipe(z.email()),
      password: z.string().min(1).max(200),
      name: z.string().trim().min(1).max(80),
    })
    .safeParse(Object.fromEntries(form));
  if (!input.success) return no("Please enter your name, your whole email address and its password.");
  const db = getDb();
  const problem = await connectMailbox(db, who.id, input.data);
  if (problem) return no(problem);
  await log(db, who, "Connected their own mailbox");
  return yes("Connected.");
}

export async function forgetOwn(): Promise<void> {
  const who = await requireOwnLogin();
  await forgetMailbox(getDb(), who.id);
  await log(getDb(), who, "Took their own mailbox off");
  redirect("/staff/inbox/own");
}

export async function changeOwn(_: Result, form: FormData): Promise<Result> {
  const who = await requireOwnLogin();
  const [uid, box, what] = [Id.safeParse(form.get("uid")), form.get("box"), form.get("do")];
  const mine = await readOwnMailbox(getDb(), who.id);
  if (!mine || !uid.success || !isBox(box) || (what !== "bin" && what !== "unread")) {
    return no("Please open this page again.");
  }
  try {
    await changeMail(mine, box, uid.data, what);
  } catch (error) {
    return no(whatWentWrong(error));
  }
  redirect(`/staff/inbox/own?box=${box}`);
}
