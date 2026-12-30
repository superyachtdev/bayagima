import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { CustomerScreen } from "@/components/customer-screen";
import { getDb } from "@/db";
import { readView, SCREEN_COOKIE } from "@/lib/customer-screen";
import "@/styles/customer-screen.css";

export const metadata: Metadata = {
  title: "Your bill",
  robots: { index: false },
  // Without Safari's bars when it is opened from the home screen.
  appleWebApp: { capable: true, title: "Bayagima", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: "#f4f5f2" };

/** The iPad in front of outside guests, see `src/lib/customer-screen.ts`. */
export default async function CustomerScreenPage() {
  const key = (await cookies()).get(SCREEN_COOKIE)?.value;
  return <CustomerScreen first={await readView(getDb(), key)} />;
}
