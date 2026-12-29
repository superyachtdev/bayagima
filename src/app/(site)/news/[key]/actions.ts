"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { stopByKey } from "@/lib/news";

export async function stopEmails(form: FormData): Promise<void> {
  const key = String(form.get("key") ?? "");
  await stopByKey(getDb(), key);
  redirect(`/news/${encodeURIComponent(key)}`);
}
