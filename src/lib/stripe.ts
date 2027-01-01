import "server-only";
import Stripe from "stripe";
import { isFirst } from "./place";

let client: Stripe | undefined;

/** Stripe, or null until its two secrets are set. Without the webhook secret we would miss payments. */
export function getStripe(): Stripe | null {
  if (!isFirst()) return null;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || !process.env.STRIPE_WEBHOOK_SECRET) return null;
  // Cloudflare has fetch, but not the Node networking that Stripe uses by default.
  return (client ??= new Stripe(key, {
    httpClient: Stripe.createFetchHttpClient(),
    timeout: 15_000,
    maxNetworkRetries: 1,
  }));
}

/**
 * The key that the guest's browser needs for the card fields, or null. Everyone can see it, so
 * anything that is not a publishable key stays here. It must be of the same mode as the secret key.
 */
export function publishableKey(): string | null {
  const key = process.env.STRIPE_PUBLISHABLE_KEY?.trim() ?? "";
  return key.startsWith(inTestMode() ? "pk_test_" : "pk_live_") ? key : null;
}

/** With a test key, only Stripe's test cards work and no money moves. */
export const inTestMode = () => /^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY ?? "");

/** Checks that a message really comes from Stripe. Throws if it does not. */
export function readStripeEvent(stripe: Stripe, body: string, signature: string) {
  return stripe.webhooks.constructEventAsync(
    body,
    signature,
    process.env.STRIPE_WEBHOOK_SECRET!,
    undefined,
    Stripe.createSubtleCryptoProvider(),
  );
}
