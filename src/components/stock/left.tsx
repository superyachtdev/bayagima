import { W } from "@/components/simple/words";

/** How many more the stock is enough for, once that is few. It never stops an order. */
export const Left = ({ left }: { left?: number }) =>
  left !== undefined &&
  left <= 10 && (
    <small className="warn stock-left">{left === 0 ? W.noneLeft : W.fewLeft(left)}</small>
  );
