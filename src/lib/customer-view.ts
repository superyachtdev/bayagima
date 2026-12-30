/** What the customer iPad gets from us. Only what the guest may see. */
type Price = { main: string; small: string };
export type ScreenView =
  | { show: "setup" }
  | { show: "idle" }
  | { show: "thanks" }
  | {
      show: "bill";
      /** Goes back with Accept, to say which bill they saw. */
      seen: number;
      accepted: boolean;
      name: string;
      lines: ({ id: number; what: string; when: string } & Price)[];
      paid: Price | null;
      toPay: Price;
    };
