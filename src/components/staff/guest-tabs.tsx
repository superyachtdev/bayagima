import type { Permission } from "@/lib/permissions";
import { Tabs } from "./head";

type Props = { here: "guests" | "reviews"; can: Permission[] };

export const GuestTabs = ({ here, can }: Props) => (
  <Tabs
    label="Guests"
    tabs={[
      { name: "Guests", href: "/staff/guests", here: here === "guests", needs: "guests" as const },
      {
        name: "Reviews",
        href: "/staff/guests/reviews",
        here: here === "reviews",
        needs: "guests" as const,
      },
    ].filter(({ needs }) => can.includes(needs))}
  />
);
