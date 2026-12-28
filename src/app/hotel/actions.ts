"use server";

import { withDb } from "@/db";
import { saveHotelSignup } from "@/lib/signups";

export type SignupState = { status: "idle" | "saved" | "invalid" | "failed"; email: string };

export async function signUp(_: SignupState, form: FormData): Promise<SignupState> {
  const email = String(form.get("email") ?? "");
  // People never see this field. Bots fill it in, and are told all went well.
  if (form.get("website")) return { status: "saved", email };
  try {
    const saved = await withDb((db) => saveHotelSignup(db, email));
    return { status: saved ? "saved" : "invalid", email };
  } catch (error) {
    // Database errors can quote the address, so only the kind of error is logged.
    console.error("Hotel sign-up failed:", error instanceof Error ? error.name : "unknown");
    return { status: "failed", email };
  }
}
