import "server-only";
import type { Db } from "@/db";
import { mainAddress } from "./address.mjs";
import { planStayEmails, sendWaiting } from "./booking-emails";
import { todayInSriLanka } from "./dates";
import { emailSettings } from "./email";
import { cleanAfterChange, forgetPassports } from "./front-desk";
import { linkGuests } from "./guests";
import { readSettings, saveSettings } from "./hotel-settings";
import { chargeSecondHalves, settleOldLater } from "./later-payments";
import { dropOldChats } from "./guest-chat";
import { releaseHolds } from "./bookings";
import { dropOldHolds } from "./holds";
import { dropOldPhoneOrders } from "./phone-orders";
import { makeJobs } from "./jobs";
import { planOwnMailings, sendNews } from "./news";
import { getStripe } from "./stripe";

/** Lets Cloudflare's timer in, and nobody else. `worker.mjs` makes up the key. */
export const isFromTimer = (request: Request): boolean => {
  const { clockKey } = globalThis as { clockKey?: string };
  return !!clockKey && request.headers.get("x-clock") === clockKey;
};

/**
 * What has to happen without anyone asking: emails that wait, and passport details whose time is
 * over. Cloudflare starts it every quarter of an hour, and so does opening the Today page. Every
 * step can run twice, and one that fails does not hold up the others.
 *
 * `openAt` is the address of the site as a visitor sees it. The timer has no visitor, so it uses
 * the last one.
 */
export async function runClock(db: Db, openAt: string | null, now = new Date()): Promise<void> {
  const settings = await readSettings(db);
  const url = mainAddress(process.env.SITE_URL) || openAt || settings.url;
  if (openAt && openAt !== settings.url) await saveSettings(db, { url: openAt });

  const email = emailSettings();
  const stripe = getStripe();
  const steps: [string, () => Promise<unknown>][] = [
    ["link guests", () => linkGuests(db)],
    ["settle later payments", async () => stripe && settleOldLater({ db, stripe }, now)],
    ["charge second halves", async () => stripe && chargeSecondHalves({ db, stripe }, now)],
    ["free rooms on hold", () => releaseHolds(db, now)],
    ["drop old holds", () => dropOldHolds(db, now)],
    ["make repeating jobs", () => makeJobs(db, todayInSriLanka(now), now)],
    ["drop old phone orders", () => dropOldPhoneOrders(db, now)],
    ["drop old chats", () => dropOldChats(db, now)],
    ["mark rooms to clean", () => cleanAfterChange(db, todayInSriLanka(now))],
    ["forget passports", () => forgetPassports(db, settings.keepPassportDays, todayInSriLanka(now))],
  ];
  if (email && url) {
    steps.push(
      ["plan stay emails", () => planStayEmails(db, now)],
      ["send booking emails", () => sendWaiting(db, email, url, now)],
      ["plan own mailings", () => planOwnMailings(db, now)],
      ["send news", () => sendNews(db, email, url, now)],
    );
  }
  for (const [name, step] of steps) {
    try {
      await step();
    } catch (error) {
      // Database errors can quote a guest, so only the kind of error is logged.
      console.error(`Could not ${name}:`, error instanceof Error ? error.name : "unknown");
    }
  }
}
