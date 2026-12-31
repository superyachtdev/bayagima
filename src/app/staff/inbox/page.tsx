import { redirect } from "next/navigation";
import { requireOwnLogin } from "../session";

export default async function InboxPage() {
  const who = await requireOwnLogin();
  redirect(who.can.includes("messages") ? "/staff/guests/messages" : "/staff/inbox/own");
}
