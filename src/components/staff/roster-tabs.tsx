import { Tabs } from "./head";

export const RosterTabs = ({ here }: { here: "week" | "hours" }) => (
  <Tabs
    label="Roster"
    tabs={[
      { href: "/staff/roster", name: "Week", here: here === "week" },
      { href: "/staff/roster/hours", name: "Hours worked", here: here === "hours" },
    ]}
  />
);
