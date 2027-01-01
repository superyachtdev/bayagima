import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { readMenu } from "@/components/staff/menu";
import { getDb, getMainDb, type Db } from "@/db";
import { LANGUAGE_COOKIE, type Language } from "@/lib/language";
import type { Permission } from "@/lib/permissions";
import { FIRST, isFirst, PLACE_COOKIE, toCookie, type Place } from "@/lib/place";
import { OWNER_ID, SESSION_SECONDS, signOut, whoIs, whoWaits, type StaffMember } from "@/lib/staff";
import { hasTeam } from "@/lib/team";

export const SESSION_COOKIE = "staff";

export const currentStaff = cache(async (): Promise<StaffMember | null> => {
  // Cookies come first: they tell Next.js not to build these pages ahead, without a database.
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const person = await whoIs(getDb(), token);
  // Whoever visits from the first property is only here while they may open others there.
  return person?.visits && !(await currentDirector()) ? null : person;
});

/**
 * The login at the first property of someone who may add and open the others, wherever they are
 * now. Null for everyone else.
 */
export const currentDirector = cache(async (): Promise<StaffMember | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const person = await whoIs(getMainDb(), token);
  return person?.director ? person : null;
});

export type OwnLogin = { who: StaffMember; db: Db; token: string };

/**
 * Who gave the right password in this browser and still has to type a code from their app, with
 * the database that their login is in. Visitors sign in at the first property.
 */
export async function currentWaiting(): Promise<OwnLogin | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  for (const db of isFirst() ? [getDb()] : [getDb(), getMainDb()]) {
    const who = await whoWaits(db, token);
    if (who) return { who, db, token };
  }
  return null;
}

/** The login of whoever is here, where they sign in with it. Null if it needs no app. */
export async function ownLogin(): Promise<OwnLogin | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const here = await requireOwnLogin();
  const visits = here.visits && !isFirst();
  const who = visits ? await currentDirector() : here;
  return token && who?.twoStep ? { who, db: visits ? getMainDb() : getDb(), token } : null;
}

/** Makes this browser work at a property. It lasts as long as a login, or longer for an iPad that shows bills. */
export async function rememberPlace(at: Place, seconds = SESSION_SECONDS): Promise<void> {
  const jar = await cookies();
  if (at.slot === FIRST.slot) return void jar.delete({ name: PLACE_COOKIE, path: "/" });
  jar.set(PLACE_COOKIE, toCookie(at), {
    // The browser reads the time zone and the money from it. It opens nothing without a login.
    httpOnly: false,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: seconds,
  });
}

/**
 * Makes simple mode speak this language in this browser. Logins that have a normal view keep it in
 * English, so for them it counts on the simple screens only.
 */
export async function rememberLanguage(to: Language, isSimple: boolean): Promise<void> {
  const jar = await cookies();
  if (to === "en") return void jar.delete({ name: LANGUAGE_COOKIE, path: "/staff" });
  jar.set(LANGUAGE_COOKIE, isSimple ? to : `${to}.simple`, {
    // The browser reads it to write the same words.
    httpOnly: false,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/staff",
    maxAge: 365 * 24 * 60 * 60,
  });
}

/** Someone who visits from the first property is signed in at both. */
export async function signOutAnywhere(token: string): Promise<void> {
  await signOut(getDb(), token);
  if (!isFirst()) await signOut(getMainDb(), token);
}

export async function requireDirector(): Promise<StaffMember> {
  const person = await currentDirector();
  if (!person) redirect("/staff/today");
  return person;
}

/** The first page that this person may open, from their menu before what is under More. */
function homeOf(person: StaffMember): string {
  if (person.simple) return "/staff/simple";
  const { main, more } = readMenu(person);
  const first = [...main.flatMap((section) => section.pages), ...more].find(
    ({ needs }) => needs !== "own login",
  );
  return first?.href ?? "/staff/sign-in";
}

/**
 * On a login in simple mode, someone has to clock in before anything opens. Until the first person
 * is added under Manage staff there is nobody to choose, so then it opens without.
 */
async function atWork(): Promise<StaffMember> {
  const person = await currentStaff();
  if (!person) redirect("/staff/sign-in");
  if (person.simple && !person.shiftId && (await hasTeam(getDb()))) redirect("/staff/clock-in");
  return person;
}

/** For the first page of simple mode, which shows only what the person may do. */
export async function requireAnyone(): Promise<StaffMember> {
  return atWork();
}

/**
 * Every backend page and every action starts with this, because each can be reached by itself.
 * It lets in people whose group has at least one of these permissions, and sends the others to
 * their own first page.
 */
export async function requireStaff(...anyOf: [Permission, ...Permission[]]): Promise<StaffMember> {
  const person = await atWork();
  if (!anyOf.some((p) => person.can.includes(p))) redirect(homeOf(person));
  return person;
}

/** For what belongs to one person. Logins in simple mode are shared, so they have none of it. */
export async function requireOwnLogin(): Promise<StaffMember> {
  const person = await atWork();
  if (person.simple) redirect(homeOf(person));
  return person;
}

/** Only the owner decides what the groups can do. */
export async function requireOwner(): Promise<StaffMember> {
  const person = await currentStaff();
  if (!person) redirect("/staff/sign-in");
  if (person.id !== OWNER_ID) redirect(homeOf(person));
  return person;
}
