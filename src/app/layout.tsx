import type { Metadata } from "next";
import { Cormorant_Garamond, Manrope } from "next/font/google";
import { site } from "@/content/site";
import "@/styles/site.css";

const display = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-display",
});
const text = Manrope({ subsets: ["latin"], variable: "--font-text" });

export const metadata: Metadata = {
  // For the picture that shows when someone shares a link.
  metadataBase: new URL(site.url),
  title: { default: `${site.name}, a villa in Ahangama, Sri Lanka`, template: `%s, ${site.name}` },
  description: site.description,
  openGraph: { siteName: site.name, type: "website", locale: "en_GB" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable}`}>
      <body>{children}</body>
    </html>
  );
}
