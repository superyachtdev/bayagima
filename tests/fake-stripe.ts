import type Stripe from "stripe";

type Session = {
  id: string;
  url: string | null;
  status: "open" | "complete" | "expired";
  payment_intent: Payment | null;
};
type Payment = {
  id: string;
  status: "requires_capture" | "succeeded" | "canceled";
  amount: number;
  amount_received: number;
  cancellation_reason: string | null;
  latest_charge: { amount_refunded: number };
};

/** The few parts of Stripe that bookings use, with the same rules about what can follow what. */
export class FakeStripe {
  down = false;
  captures = 0;
  refunded = 0;
  lastCheckout?: Stripe.Checkout.SessionCreateParams;
  /** Payments from before the days that are asked for. */
  olderPayments = new Set<string>();
  private refundsMade: { id: string; payment_intent?: string }[] = [];
  private sessions = new Map<string, Session>();
  private totals = new Map<string, number>();

  guestPays(booking: string) {
    const session = this.sessions.get(`cs_${booking}`)!;
    if (session.status !== "open") throw new Error("This page is closed");
    session.status = "complete";
    session.url = null;
    session.payment_intent = {
      id: `pi_${booking}`,
      status: "requires_capture",
      amount: this.totals.get(session.id)!,
      amount_received: 0,
      cancellation_reason: null,
      latest_charge: { amount_refunded: 0 },
    };
  }

  charged(booking: string): number {
    const payment = this.sessions.get(`cs_${booking}`)!.payment_intent;
    return payment?.status === "succeeded" ? payment.amount : 0;
  }

  private async answer<T>(value: () => T): Promise<T> {
    await new Promise((done) => setTimeout(done, 1));
    if (this.down) throw new Error("Stripe is down");
    return structuredClone(value());
  }

  private payment(id: string): Payment {
    return this.sessions.get(id.replace("pi_", "cs_"))!.payment_intent!;
  }

  checkout = {
    sessions: {
      create: (params: Stripe.Checkout.SessionCreateParams) =>
        this.answer(() => {
          this.lastCheckout = params;
          const id = `cs_${params.client_reference_id}`;
          const session: Session = {
            id,
            url: `https://stripe.example/${id}`,
            status: "open",
            payment_intent: null,
          };
          this.sessions.set(id, session);
          this.totals.set(
            id,
            params.line_items!.reduce(
              (sum, l) => sum + l.quantity! * Number(l.price_data!.unit_amount),
              0,
            ),
          );
          return session;
        }),
      retrieve: (id: string) => this.answer(() => this.sessions.get(id)!),
      expire: (id: string) =>
        this.answer(() => {
          const session = this.sessions.get(id)!;
          if (session.status !== "open") throw new Error("Only open pages can be closed");
          session.status = "expired";
          session.url = null;
          return session;
        }),
    },
  };

  paymentIntents = {
    retrieve: (id: string) => this.answer(() => this.payment(id)),
    capture: (id: string) =>
      this.answer(() => {
        const payment = this.payment(id);
        if (payment.status !== "requires_capture") throw new Error("Nothing to capture");
        payment.status = "succeeded";
        payment.amount_received = payment.amount;
        this.captures++;
        return payment;
      }),
    cancel: (id: string, { cancellation_reason }: Stripe.PaymentIntentCancelParams) =>
      this.answer(() => {
        const payment = this.payment(id);
        if (payment.status !== "requires_capture") throw new Error("Too late to cancel");
        payment.status = "canceled";
        payment.cancellation_reason = cancellation_reason ?? null;
        return payment;
      }),
  };

  refunds = {
    create: ({ payment_intent, amount }: Stripe.RefundCreateParams) =>
      this.answer(() => {
        this.payment(payment_intent!).latest_charge.amount_refunded += amount!;
        this.refunded += amount!;
        this.refundsMade.push({ id: `re_${this.refundsMade.length}`, payment_intent });
        return { status: "succeeded" };
      }),
    list: () => this.answer(() => ({ data: this.refundsMade, has_more: false })),
  };

  charges = {
    list: () =>
      this.answer(() => ({
        data: [...this.sessions.values()].flatMap(({ payment_intent: p }) =>
          p?.status === "succeeded" && !this.olderPayments.has(p.id)
            ? [
                {
                  id: p.id.replace("pi_", "ch_"),
                  payment_intent: p.id,
                  captured: true,
                  amount_captured: p.amount,
                  amount_refunded: p.latest_charge.amount_refunded,
                  metadata: { booking: p.id.slice(3) },
                },
              ]
            : [],
        ),
        has_more: false,
      })),
  };
}
