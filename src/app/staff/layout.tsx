import type { Metadata } from "next";
import "@/styles/staff.css";
import "@/styles/simple.css";

export const metadata: Metadata = {
  title: { default: "Backend", template: "%s, Bayagima backend" },
  robots: { index: false },
};

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return <div className="adm">{children}</div>;
}
