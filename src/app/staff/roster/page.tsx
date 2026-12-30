import type { Metadata } from "next";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";

export const metadata: Metadata = { title: "Staff roster" };

export default async function RosterPage() {
  const who = await requireStaff("team");
  return (
    <>
      <Bar who={who} here="/staff/roster" />
      <main>
        <Head title="Staff roster" about="Nothing here yet." />
      </main>
    </>
  );
}
