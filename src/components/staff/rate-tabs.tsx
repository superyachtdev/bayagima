import { Tabs } from "./head";
import { isFirst } from "@/lib/place";

/** The hotel's room types, and what is the same for all of them. */
export const RateTabs = ({
  types,
  here,
}: {
  types: { id: string; name: string }[];
  here: string;
}) => (
  <Tabs
    label="Room types"
    tabs={[
      ...types.map(({ id, name }) => ({
        href: `/staff/rates?room=${id}`,
        name,
        here: id === here,
      })),
      { href: "/staff/rates/options", name: "Booking options", here: here === "options" },
      ...(isFirst()
        ? [{ href: "/staff/rates/sites", name: "Booking sites", here: here === "sites" }]
        : []),
    ]}
  />
);
