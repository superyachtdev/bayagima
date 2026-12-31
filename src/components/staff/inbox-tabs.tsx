import type { StaffMember } from "@/lib/staff";
import { Tabs } from "./head";

/** What guests write to the hotel, and beside it the mailbox of whoever signed in. */
export const InboxTabs = ({ here, who }: { here: "messages" | "own"; who: StaffMember }) => (
  <Tabs
    label="Inbox"
    tabs={[
      ...(who.can.includes("messages")
        ? [{ name: "Guest messages", href: "/staff/guests/messages", here: here === "messages" }]
        : []),
      ...(who.simple ? [] : [{ name: "My email", href: "/staff/inbox/own", here: here === "own" }]),
    ]}
  />
);
