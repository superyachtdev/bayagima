import { Tabs } from "./head";

export const GuestTabs = ({ here }: { here: "guests" | "reviews" }) => (
  <Tabs
    label="Guests"
    tabs={[
      { name: "Guests", href: "/staff/guests", here: here === "guests" },
      { name: "Reviews", href: "/staff/guests/reviews", here: here === "reviews" },
    ]}
  />
);
