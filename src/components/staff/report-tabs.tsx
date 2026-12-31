import { Tabs } from "./head";

export const ReportTabs = ({ here }: { here: "month" | "own" | "ahead" }) => (
  <Tabs
    label="Reports"
    tabs={[
      { name: "By month", href: "/staff/reports", here: here === "month" },
      { name: "Your own", href: "/staff/reports/own", here: here === "own" },
      { name: "Months ahead", href: "/staff/reports/ahead", here: here === "ahead" },
    ]}
  />
);
