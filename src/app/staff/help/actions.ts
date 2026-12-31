"use server";

import { requireAnyone } from "../session";
import { getDb } from "@/db";
import { isPushAddress, joinPhone, leavePhone, publicKey } from "@/lib/push";

/** Notes on the phone of whoever is signed in. */

export async function askPushKey(): Promise<string> {
  await requireAnyone();
  return publicKey(getDb());
}

export async function setPhone(address: string, on: boolean): Promise<boolean> {
  const who = await requireAnyone();
  if (typeof address !== "string" || address.length > 1000 || !isPushAddress(address)) return false;
  if (on) await joinPhone(getDb(), who.id, address);
  else await leavePhone(getDb(), address);
  return true;
}
