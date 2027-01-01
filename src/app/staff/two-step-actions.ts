"use server";

import { redirect } from "next/navigation";
import { no, type Result } from "./forms";
import { currentWaiting, ownLogin } from "./session";
import { log } from "@/lib/staff";
import { checkCode, finishSetup, hasApp, letIn, MOST_TRIES, startAgain, type Checked } from "@/lib/two-step";

/** What to say about a code that didn't work. Null if it did. */
const problem = (checked: Checked): string | null =>
  checked === "app" || checked === "backup"
    ? null
    : checked === "wrong"
      ? "That code is not right. Each code works once, so wait for the next one in the app."
      : "That was a lot of wrong codes. Please wait 15 minutes, then try again.";

const LOCKED = `Typed ${MOST_TRIES} wrong codes for the authenticator app`;

/** The second step of signing in, for someone who has their app. */
export async function passCode(_: Result, form: FormData): Promise<Result> {
  const found = await currentWaiting();
  if (!found) redirect("/staff/sign-in");
  const { who, db, token } = found;
  const typed = String(form.get("code") ?? "") || String(form.get("backup") ?? "");
  if (!typed) return no("Please type the code from your app.");
  // After the owner's password changed there is no app to check against, and the page shows a new one.
  if (!(await hasApp(db, who.id))) redirect("/staff/two-step");
  const checked = await checkCode(db, who.id, typed);
  if (checked === "locked") await log(db, who, LOCKED);
  const wrong = problem(checked);
  if (wrong) return no(wrong);
  await letIn(db, token);
  if (checked === "backup") await log(db, who, "Signed in with a backup code");
  if (form.get("for") === "screen") redirect("/staff/clock-in?for=screen");
  redirect(checked === "backup" && !who.simple ? "/staff/authenticator?backup=1" : "/staff/today");
}

/** The first code from a new app. */
export async function confirmApp(
  _: unknown,
  form: FormData,
): Promise<{ codes: string[] } | { message: string }> {
  const found = await currentWaiting();
  if (!found) redirect("/staff/sign-in");
  const { who, db, token } = found;
  const done = await finishSetup(db, who.id, token, String(form.get("code") ?? ""));
  if (done === "wrong") {
    return { message: "That code is not right. Check that you scanned this square, and type the newest code." };
  }
  // Someone who knows the password was faster, in another browser.
  if (done === "taken") redirect("/staff/two-step");
  await log(db, who, "Set up an authenticator app");
  return { codes: done };
}

/** A new phone or new backup codes, for someone who is signed in. */
export async function renewApp(_: Result, form: FormData): Promise<Result> {
  const found = await ownLogin();
  if (!found) redirect("/staff/today");
  const { who, db, token } = found;
  const checked = await checkCode(db, who.id, String(form.get("code") ?? ""));
  if (checked === "locked") await log(db, who, LOCKED);
  const wrong = problem(checked);
  if (wrong) return no(wrong);
  await startAgain(db, who.id, token);
  await log(db, who, "Took off their authenticator app, to set up a new one");
  redirect("/staff/two-step");
}
