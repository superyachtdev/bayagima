/** What we say about the card, next to every button that leads to a payment. */
export const secured = (keepsCard: boolean) =>
  keepsCard
    ? "Secured by Stripe, which keeps your card for the second payment. We never see your card details."
    : "Your card payment is secured by Stripe. We never save your card details.";
