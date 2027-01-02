import type Stripe from "stripe";

type Session = {
  id: string;
  client_secret: string;
  status: "open" | "complete" | "expired";
  payment_intent: Payment | null;
};
type Payment = {
  id: string;
  status: "requires_capture" | "succeeded" | "canceled" | "requires_payment_method";
  customer: string | null;
  payment_method: string | null;
  metadata: Stripe.Metadata;
  last_payment_error: { code?: string; decline_code?: string } | null;
  amount: number;
  amount_received: number;
  cancellation_reason: string | null;
  latest_charge: {
    amount_refunded: number;
    amount_captured: number;
    /** In the currency of our bank account. */
    balance_transaction: { amount: number; fee: number } | null;
  };
};

/** The few parts of Stripe that bookings use, with the same rules about what can follow what. */
export class FakeStripe {
  down = false;
  /** Stripe can take a while to say what it kept. */
  noFeeYet = false;
  captures = 0;
  refunded = 0;
  lastCheckout?: Stripe.Checkout.SessionCreateParams;
  /** Payments from before the days that are asked for. */
  olderPayments = new Set<string>();
  private refundKeys = new Map<string, number>();
  private refundsMade: { id: string; payment_intent?: string; amount: number; status: string }[] = [];
  /** What becomes of new refunds. */
  refundStatus = "succeeded";
  /** Says no to a card that is charged without the guest. */
  declines = false;
  /** Charges the card, but the answer never reaches us. */
  losesAnswer = false;
  /** Payments that we made without a page for the guest. */
  offSession: (Payment & { key: string })[] = [];
  private sessions = new Map<string, Session>();
  private totals = new Map<string, number>();

  guestPays(booking: string) {
    const session = this.sessions.get(`cs_${booking}`)!;
    if (session.status !== "open") throw new Error("This page is closed");
    session.status = "complete";
    session.payment_intent = {
      id: `pi_${booking}`,
      status: "requires_capture",
      // Stripe only keeps the card when it was asked to.
      customer: this.keeps.has(session.id) ? `cus_${booking}` : null,
      payment_method: `pm_${booking}`,
      metadata: { booking },
      last_payment_error: null,
      amount: this.totals.get(session.id)!,
      amount_received: 0,
      cancellation_reason: null,
      latest_charge: { amount_refunded: 0, amount_captured: 0, balance_transaction: null },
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

  private keeps = new Set<string>();

  private payment(id: string): Payment {
    const ours = this.offSession.find((p) => p.id === id);
    if (ours) return ours;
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
            client_secret: `${id}_secret`,
            status: "open",
            payment_intent: null,
          };
          this.sessions.set(id, session);
          if (
            params.customer_creation === "always" &&
            params.payment_intent_data?.setup_future_usage === "off_session"
          ) {
            this.keeps.add(id);
          }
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
                return session;
        }),
    },
  };

  paymentIntents = {
    retrieve: (id: string) => this.answer(() => this.payment(id)),
    list: ({ customer }: Stripe.PaymentIntentListParams) =>
      this.answer(() => ({
        data: this.offSession.filter((p) => p.customer === customer),
        has_more: false,
      })),
    create: async (p: Stripe.PaymentIntentCreateParams, { idempotencyKey }: Stripe.RequestOptions) => {
      const payment = await this.answer(() => {
        const before = this.offSession.find((o) => o.key === idempotencyKey);
        if (before) return before;
        const made = {
          key: idempotencyKey!,
          id: `pi_${idempotencyKey}`,
          status: this.declines ? ("requires_payment_method" as const) : ("succeeded" as const),
          customer: p.customer!,
          payment_method: p.payment_method!,
          metadata: p.metadata as Stripe.Metadata,
          last_payment_error: this.declines ? { decline_code: "insufficient_funds" } : null,
          amount: p.amount,
          amount_received: this.declines ? 0 : p.amount,
          cancellation_reason: null,
          latest_charge: {
            amount_refunded: 0,
            amount_captured: p.amount,
            balance_transaction: { amount: 10000, fee: 400 },
          },
        };
        this.offSession.push(made);
        return made;
      });
      if (this.losesAnswer) throw new Error("The connection was lost");
      if (payment.status !== "succeeded") {
        throw Object.assign(new Error("Declined"), {
          type: "StripeCardError",
          code: "card_declined",
          decline_code: "insufficient_funds",
        });
      }
      return payment;
    },
    capture: (id: string) =>
      this.answer(() => {
        const payment = this.payment(id);
        if (payment.status !== "requires_capture") throw new Error("Nothing to capture");
        payment.status = "succeeded";
        payment.amount_received = payment.amount;
        payment.latest_charge.amount_captured = payment.amount;
        payment.latest_charge.balance_transaction = this.noFeeYet ? null : { amount: 40839, fee: 1929 };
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
    create: (
      { payment_intent, amount }: Stripe.RefundCreateParams,
      { idempotencyKey }: Stripe.RequestOptions = {},
    ) =>
      this.answer(() => {
        const before = idempotencyKey && this.refundKeys.get(idempotencyKey);
        if (before && before !== amount) throw new Error("This key was used for another amount");
        if (before) return { status: this.refundStatus };
        if (idempotencyKey) this.refundKeys.set(idempotencyKey, amount!);
        this.payment(payment_intent!).latest_charge.amount_refunded += amount!;
        this.refunded += amount!;
        const status = this.refundStatus;
        this.refundsMade.push({ id: `re_${this.refundsMade.length}`, payment_intent, amount: amount!, status });
        return { status };
      }),
    list: ({ payment_intent: of }: Stripe.RefundListParams = {}) =>
      this.answer(() => ({
        data: this.refundsMade.filter((r) => !of || r.payment_intent === of),
        has_more: false,
      })),
    /** Later news about every refund. */
    becomeAll: (status: string) => this.refundsMade.forEach((r) => (r.status = status)),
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
