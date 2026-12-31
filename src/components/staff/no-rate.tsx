import { localMoney } from "@/lib/place";
/** Shown where rupees are needed before we have the first exchange rate. */
export const NoRate = () => (
  <p className="bad">
    We have no exchange rate for {localMoney()} yet. It comes by itself. Please try again in a few minutes.
  </p>
);
