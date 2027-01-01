import { Tabs } from "./head";

export const AdTabs = ({ here }: { here: "ads" | "checkout" }) => (
  <Tabs
    label="Ads and checkout"
    tabs={[
      { name: "Google Ads", href: "/staff/ads", here: here === "ads" },
      { name: "Checkout", href: "/staff/ads/checkout", here: here === "checkout" },
    ]}
  />
);
