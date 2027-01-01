import "server-only";
import { createCipheriv, createDecipheriv, pbkdf2Sync, randomBytes } from "node:crypto";
import { ownerPassword } from "./staff";

/**
 * Secrets that we have to read back, locked before they go into the database. `what` says what it
 * is and whose, so that one can't be put in the place of another.
 */

/** The key comes from the owner's password, which is only in Cloudflare. */
const keyFor = (salt: Buffer, what: string) =>
  pbkdf2Sync(ownerPassword() ?? "", Buffer.concat([salt, Buffer.from(what)]), 20_000, 32, "sha256");

export function lock(secret: string, what: string): string {
  if (!ownerPassword()) throw new Error("OWNER_PASSWORD is missing");
  const [salt, start] = [randomBytes(16), randomBytes(12)];
  const cipher = createCipheriv("aes-256-gcm", keyFor(salt, what), start);
  const hidden = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [salt, start, cipher.getAuthTag(), hidden].map((part) => part.toString("base64")).join(".");
}

/** Null once the owner's password was changed. */
export function unlock(locked: string, what: string): string | null {
  try {
    const [salt, start, tag, hidden] = locked.split(".").map((part) => Buffer.from(part, "base64"));
    const cipher = createDecipheriv("aes-256-gcm", keyFor(salt, what), start, { authTagLength: 16 });
    cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(hidden), cipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
