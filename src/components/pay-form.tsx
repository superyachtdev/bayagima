"use client";

import { loadStripe } from "@stripe/stripe-js/pure";
import type {
  Appearance,
  StripeCheckoutElementsSdk,
  StripeExpressCheckoutElementConfirmEvent,
} from "@stripe/stripe-js";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { notePaymentProblem } from "@/app/(site)/reserve/actions";
import { money } from "@/lib/rates";
import { secured } from "./secured";

type Props = {
  publishableKey: string;
  /** Lets this browser pay for this booking, and nothing else. */
  clientSecret: string;
  /** Stripe keeps the card to charge the second half of a stay. */
  keepsCard?: boolean;
};

type Actions = Extract<
  Awaited<ReturnType<StripeCheckoutElementsSdk["loadActions"]>>,
  { type: "success" }
>["actions"];

const NOT_LOADED = "The card form didn’t load. Check your connection, then open this page again.";

/** The same look as the fields of the booking form. Stripe draws these, so our CSS can't. */
const appearance: Appearance = {
  theme: "flat",
  variables: {
    colorPrimary: "#2b5145",
    colorBackground: "#ffffff",
    colorText: "#141a17",
    colorTextSecondary: "#56605b",
    colorDanger: "#8a2f22",
    fontFamily: "Manrope, -apple-system, 'Segoe UI', sans-serif",
    fontSizeBase: "16px",
    borderRadius: "16px",
    gridRowSpacing: "18px",
  },
  rules: {
    ".Input": { border: "1px solid #8c9690", boxShadow: "none", padding: "15px 18px" },
    ".Input:focus": { border: "1px solid #2b5145", boxShadow: "0 0 0 1px #2b5145" },
    ".Label": { fontSize: "15px", color: "#141a17", marginBottom: "5px" },
    ".Tab": { border: "1px solid #8c9690", boxShadow: "none" },
    ".Tab--selected": { borderColor: "#2b5145", boxShadow: "0 0 0 1px #2b5145" },
  },
};

/** Stripe's own words for what went wrong, which also go in our log. They hold no card details. */
function report(error: unknown): string {
  const { name, message } = (error ?? {}) as { name?: string; message?: string };
  const reason = [name, message].filter(Boolean).join(": ").slice(0, 400) || "no reason given";
  void notePaymentProblem(reason).catch(() => {});
  return reason;
}

/** The payment on our own page. Card numbers go from Stripe's fields straight to Stripe. */
export function PayForm({ publishableKey, clientSecret, keepsCard = false }: Props) {
  const wallets = useRef<HTMLDivElement>(null);
  const fields = useRef<HTMLDivElement>(null);
  /** The latest `pay`, for the wallet buttons that Stripe draws. */
  const payNow = useRef<(wallet?: StripeExpressCheckoutElementConfirmEvent) => void>(() => {});
  const [hasWallet, setHasWallet] = useState(false);
  const [actions, setActions] = useState<Actions | null>(null);
  /** What Stripe will charge, such as "US$1,039". */
  const [total, setTotal] = useState("");
  const [drawn, setDrawn] = useState(false);
  const [paying, setPaying] = useState(false);
  const [problem, setProblem] = useState("");
  /** Shown small under the problem, so that whoever sees it can tell us. */
  const [reason, setReason] = useState("");
  const router = useRouter();

  useEffect(() => {
    let gone = false;
    let remove = () => {};
    async function show() {
      const stripe = await loadStripe(publishableKey);
      if (gone || !fields.current || !wallets.current) return;
      if (!stripe) throw new Error("No Stripe");
      const checkout = stripe.initCheckoutElementsSdk({
        clientSecret,
        elementsOptions: {
          appearance,
          fonts: [{ cssSrc: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;600" }],
        },
      });
      // Apple Pay or Google Pay, if this device has it. Stripe then leaves it out of the card form.
      const express = checkout.createExpressCheckoutElement({
        buttonHeight: 54,
        buttonTheme: { applePay: "black", googlePay: "black" },
        buttonType: { applePay: "book", googlePay: "book" },
        layout: { maxColumns: 1, maxRows: 0, overflow: "never" },
        paymentMethodOrder: ["applePay", "googlePay"],
        paymentMethods: undefined,
      });
      const element = checkout.createPaymentElement({ layout: "tabs" });
      remove = () => {
        express.destroy();
        element.destroy();
      };
      express.on("ready", ({ availablePaymentMethods }) => setHasWallet(!!availablePaymentMethods));
      express.on("confirm", (event) => payNow.current(event));
      express.mount(wallets.current);
      element.on("ready", () => setDrawn(true));
      element.on("loaderror", ({ error }) => {
        setProblem(NOT_LOADED);
        setReason(report(error));
      });
      element.mount(fields.current);
      const loaded = await checkout.loadActions();
      if (loaded.type === "error") throw new Error(loaded.error.message);
      if (gone) return;
      // Stripe refuses every payment, by card or wallet, on a page that has not read all three of
      // these to show its total. So the button must keep showing this one, not a total of ours.
      const { total: sums, currency, minorUnitsAmountDivisor } = loaded.actions.getSession();
      setTotal(money((sums.total.minorUnitsAmount * 100) / minorUnitsAmountDivisor, currency));
      setActions(loaded.actions);
    }
    show().catch((error) => {
      if (gone) return;
      setProblem(NOT_LOADED);
      setReason(report(error));
    });
    return () => {
      gone = true;
      remove();
    };
  }, [publishableKey, clientSecret]);

  async function pay(wallet?: StripeExpressCheckoutElementConfirmEvent) {
    if (!actions || paying) {
      wallet?.paymentFailed({ reason: "fail" });
      return;
    }
    setPaying(true);
    setProblem("");
    setReason("");
    try {
      const result = await actions.confirm({
        // A bank with a page of its own sends the guest back to the session's return_url.
        redirect: "if_required",
        expressCheckoutConfirmEvent: wallet,
      });
      if (result.type === "error") {
        setProblem(result.error.message);
        report(result.error);
        setPaying(false);
        return;
      }
    } catch (error) {
      wallet?.paymentFailed({ reason: "fail" });
      // It may have gone through. If it has, the page below turns into the booking.
      setProblem("The payment didn’t finish. If this page doesn’t change, please try again.");
      setReason(report(error));
      setPaying(false);
    }
    // The server now charges the card and shows the booking.
    router.refresh();
  }

  useEffect(() => {
    payNow.current = (wallet) => void pay(wallet);
  });

  const ready = drawn && actions !== null;
  return (
    <form
      className="pay__form"
      onSubmit={(event) => {
        event.preventDefault();
        void pay();
      }}
    >
      {!ready && !problem && <p role="status">Loading the card form…</p>}
      <div ref={wallets} />
      {hasWallet && <p className="pay__or">or pay by card</p>}
      <div ref={fields} />
      {problem && <p role="alert">{problem}</p>}
      {reason && <p className="note">What Stripe said: {reason}</p>}
      <button className="go" disabled={!ready || paying}>
        {paying ? "One moment…" : `Pay ${total}`}
      </button>
      <p className="secure">
        <strong>{secured(keepsCard)}</strong>
      </p>
      <p className="note">Page version {process.env.PAGE_VERSION}.</p>
    </form>
  );
}
