import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { MENU } from "@/components/staff/menu";
import { getDb } from "@/db";
import type { Permission } from "@/lib/permissions";
import { OWNER_ID, whoIs, type StaffMember } from "@/lib/staff";

export const SESSION_COOKIE = "staff";

export const currentStaff = cache(async (): Promise<StaffMember | null> => {
  // Cookies come first: they tell Next.js not to build these pages ahead, without a database.
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return whoIs(getDb(), token);
});

/** The first page that this person may open. */
const homeOf = (person: StaffMember) =>
  person.simple
    ? "/staff/simple"
    : (MENU.flatMap((group) => group.pages).find(
    ({ needs }) => needs !== "owner" && person.can.includes(needs),
  )?.href ?? "/staff/sign-in");

/** For the first page of simple mode, which shows only what the person may do. */
export async function requireAnyone(): Promise<StaffMember> {
  return (await currentStaff()) ?? redirect("/staff/sign-in");
}

/**
 * Every backend page and every action starts with this, because each can be reached by itself.
 * It lets in people whose group has at least one of these permissions, and sends the others to
 * their own first page.
 */
export async function requireStaff(...anyOf: [Permission, ...Permission[]]): Promise<StaffMember> {
  const person = await currentStaff();
  if (!person) redirect("/staff/sign-in");
  if (!anyOf.some((p) => person.can.includes(p))) redirect(homeOf(person));
  return person;
}

/** Only the owner decides what the groups can do. */
export async function requireOwner(): Promise<StaffMember> {
  const person = await currentStaff();
  if (!person) redirect("/staff/sign-in");
  if (person.id !== OWNER_ID) redirect(homeOf(person));
  return person;
}
