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

/**
 * Every backend page and every action starts with this, because each can be reached by itself.
 * Housekeeping only gets in where it is named, so a new page is closed to them until we say so.
 */
export async function requireStaff(open?: "manager" | "housekeeping"): Promise<StaffMember> {
  const person = await currentStaff();
  if (!person) redirect("/staff/sign-in");
  if (person.role === "housekeeping" && open !== "housekeeping") redirect("/staff/housekeeping");
  if (open === "manager" && person.role !== "manager") redirect("/staff");
  return person;
}
