import "server-only";
import { Imap, type Wire } from "./imap";
import { Smtp } from "./smtp";

/** The way to our mail company. All our mailboxes are there. */

export type { Wire };
export type Open = (port?: number) => Wire;
export type Login = { user: string; password: string };

const HOST = "mail.spacemail.com";
const READING = 993;
const SENDING = 465;

/** `worker.mjs` gives us the way out. On a computer of our own there is none. */
export function openWire(port = READING): Wire {
  const { openSocket } = globalThis as {
    openSocket?: (to: { hostname: string; port: number }, how: { secureTransport: "on"; allowHalfOpen: false }) => Wire;
  };
  if (!openSocket) throw new Error("Mailboxes only open on Cloudflare");
  return openSocket({ hostname: HOST, port }, { secureTransport: "on", allowHalfOpen: false });
}

/** Closes the line whatever happens, and never waits without end. */
async function onWire<T>(wire: Wire, seconds: number, work: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error("The mail server took too long")), seconds * 1000);
  });
  try {
    return await Promise.race([work(), tooLong]);
  } catch (error) {
    await Promise.resolve(wire.close()).catch(() => {});
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function withImap<T>(login: Login, work: (imap: Imap) => Promise<T>, open: Open = openWire): Promise<T> {
  const wire = open(READING);
  return onWire(wire, 25, async () => {
    const imap = new Imap(wire);
    await imap.signIn(login.user, login.password);
    const result = await work(imap);
    await imap.leave();
    return result;
  });
}

export function sendAs(login: Login, to: string[], email: string, open: Open = openWire): Promise<void> {
  const wire = open(SENDING);
  return onWire(wire, 60, async () => {
    const smtp = new Smtp(wire);
    await smtp.signIn(login.user, login.password);
    await smtp.send(login.user, to, email);
    await smtp.leave();
  });
}
