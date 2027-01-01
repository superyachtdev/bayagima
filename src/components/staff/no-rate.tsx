import { W } from "@/components/simple/words";
import { localMoney } from "@/lib/place";
/** Shown where rupees are needed before we have the first exchange rate. */
export const NoRate = () => (
  <p className="bad">{W.noRate(localMoney())}</p>
);
