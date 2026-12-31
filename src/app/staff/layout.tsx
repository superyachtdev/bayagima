import type { Metadata } from "next";
import "@/styles/staff.css";
import "@/styles/simple.css";

export const metadata: Metadata = {
  title: { default: "Backend", template: "%s, Bayagima backend" },
  robots: { index: false },
  // So that it can stand on a phone like an app.
  manifest: "/staff/app.webmanifest",
  appleWebApp: { capable: true, title: "Bayagima", statusBarStyle: "default" },
  icons: { apple: "/staff/app-180.png" },
};

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return <div className="adm">{children}</div>;
}
