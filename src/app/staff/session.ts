import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db";
import { whoIs, type StaffMember } from "@/lib/staff";

export const SESSION_COOKIE = "staff";

export const currentStaff = cache(async (): Promise<StaffMember | null> => {
  // Cookies come first: they tell Next.js not to build these pages ahead, without a database.
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return whoIs(getDb(), token);
});

/** Logins that only open their own pages. */
export const OWN_PAGE = { housekeeping: "/staff/housekeeping", service: "/staff/orders" };

/**
 * Every backend page and every action starts with this, because each can be reached by itself.
 * Housekeeping and service only get in where they are named, so a new page is closed to them
 * until we say so.
 */
export async function requireStaff(
  open?: "manager" | keyof typeof OWN_PAGE,
): Promise<StaffMember> {
  const person = await currentStaff();
  if (!person) redirect("/staff/sign-in");
  const { role } = person;
  if ((role === "housekeeping" || role === "service") && open !== role) redirect(OWN_PAGE[role]);
  if (open === "manager" && role !== "manager") redirect("/staff");
  return person;
}
