import "server-only";
import Stripe from "stripe";

let client: Stripe | undefined;

/** Stripe, or null until its two secrets are set. Without the webhook secret we would miss payments. */
export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || !process.env.STRIPE_WEBHOOK_SECRET) return null;
  // Cloudflare has fetch, but not the Node networking that Stripe uses by default.
  return (client ??= new Stripe(key, {
    httpClient: Stripe.createFetchHttpClient(),
    timeout: 15_000,
    maxNetworkRetries: 1,
  }));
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
