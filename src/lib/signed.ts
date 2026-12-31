import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

/** WhatsApp signs the whole body with the secret of our app there. */
export const isFromWhatsApp = (body: string, signature: string | null, secret: string) =>
  same(signature ?? "", `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
