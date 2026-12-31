import "server-only";
import { eq, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import { devices } from "@/db/schema";
import { readSettings, saveSettings } from "./hotel-settings";
import type { Permission } from "./permissions";
import { listStaff } from "./staff";

/**
 * Notes on the phones of staff. We only send an empty knock, and the phone then asks us what is
 * new (`/staff/news`). So nothing about guests passes through Google, Apple or Mozilla.
 */

const HOSTS = [/\.googleapis\.com$/, /\.push\.apple\.com$/, /\.mozilla\.com$/, /\.notify\.windows\.com$/];
/** Only the makers of browsers, so that nobody can make our server call somewhere else. */
export function isPushAddress(address: string): boolean {
  try {
    const url = new URL(address);
    return url.protocol === "https:" && !url.port && HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

const b64 = (bytes: ArrayBuffer | Uint8Array | string) =>
  Buffer.from(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes).toString("base64url");
const CURVE = { name: "ECDSA", namedCurve: "P-256" } as const;

/** The key that a phone needs to join. Made once. */
export async function publicKey(db: Db): Promise<string> {
  const { pushKeys } = await readSettings(db);
  if (pushKeys) return pushKeys.public;
  const pair = (await crypto.subtle.generateKey(CURVE, true, ["sign", "verify"])) as CryptoKeyPair;
  const made = {
    public: b64((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer),
    private: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)),
  };
  await saveSettings(db, { pushKeys: made });
  return made.public;
}

export const joinPhone = (db: Db, staffId: number, address: string, now = new Date()) =>
  db
    .insert(devices)
    .values({ address, staffId, at: now })
    .onConflictDoUpdate({ target: devices.address, set: { staffId, at: now } });
export const leavePhone = (db: Db, address: string) =>
  db.delete(devices).where(eq(devices.address, address));

/** Signs that a knock is from us, as browsers ask for (VAPID). */
export async function pass(keys: { public: string; private: string }, address: string, url: string, now = new Date()) {
  const key = await crypto.subtle.importKey("jwk", JSON.parse(keys.private), CURVE, false, ["sign"]);
  const said = `${b64(JSON.stringify({ typ: "JWT", alg: "ES256" }))}.${b64(
    JSON.stringify({
      aud: new URL(address).origin,
      exp: Math.floor(now.getTime() / 1000) + 12 * 3600,
      sub: url || "https://bayagima.com",
    }),
  )}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, Buffer.from(said));
  return `vapid t=${said}.${b64(signature)}, k=${keys.public}`;
}

/** Knocks on the phones of everyone who may do something about it. Never throws. */
export async function tellPhones(db: Db, needs: Permission): Promise<void> {
  try {
    const { pushKeys, url } = await readSettings(db);
    if (!pushKeys) return;
    const all = await db.select().from(devices);
    if (all.length === 0) return;
    const may = new Set((await listStaff(db)).filter((p) => p.can.includes(needs)).map((p) => p.id));
    const gone: string[] = [];
    await Promise.all(
      all
        .filter((d) => may.has(d.staffId))
        .map(async ({ address }) => {
          const answer = await fetch(address, {
            method: "POST",
            headers: { Authorization: await pass(pushKeys, address, url), TTL: "3600", Urgency: "high" },
            signal: AbortSignal.timeout(5_000),
          }).catch(() => null);
          // The phone no longer wants them.
          if (answer?.status === 404 || answer?.status === 410) gone.push(address);
        }),
    );
    if (gone.length > 0) await db.delete(devices).where(inArray(devices.address, gone));
  } catch (error) {
    console.error("Could not knock on phones:", error instanceof Error ? error.name : "unknown");
  }
}
