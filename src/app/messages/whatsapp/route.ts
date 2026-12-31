import { getDb } from "@/db";
import { receiveWhatsApp, whatsApp } from "@/lib/inbox";
import { isFromWhatsApp } from "@/lib/signed";

/** Meta asks this once, to check that the address is ours. */
export async function GET(request: Request) {
  const asked = new URL(request.url).searchParams;
  const settings = whatsApp();
  if (!settings || asked.get("hub.verify_token") !== settings.verify) {
    return new Response("Not for you", { status: 403 });
  }
  // Only what Meta sends, never as a web page.
  return new Response((asked.get("hub.challenge") ?? "").replace(/[^\w-]/g, ""), {
    headers: { "Content-Type": "text/plain" },
  });
}

/** WhatsApp messages to our number. Meta tries again when the answer is an error. */
export async function POST(request: Request) {
  const settings = whatsApp();
  if (!settings) return new Response("Not set up", { status: 503 });
  const body = await request.text();
  if (!isFromWhatsApp(body, request.headers.get("x-hub-signature-256"), settings.secret)) {
    return new Response("Not from WhatsApp", { status: 400 });
  }
  await receiveWhatsApp(getDb(), JSON.parse(body), settings.phoneId);
  return new Response("Thank you");
}
