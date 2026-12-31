import type { Metadata } from "next";
import Link from "next/link";
import qrcode from "qrcode-generator";
import { requireStaff } from "../../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { PrintButton } from "@/components/staff/print-button";
import { getDb } from "@/db";
import { readSettings } from "@/lib/hotel-settings";
import { siteUrl } from "@/lib/site-url";
import { isFirst } from "@/lib/place";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Menu codes" };

/** One path for all dark squares, so that it prints sharp in any size. */
function Code({ text }: { text: string }) {
  const code = qrcode(0, "M");
  code.addData(text);
  code.make();
  const size = code.getModuleCount();
  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) if (code.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
  }
  return (
    // The empty edge is part of the code, or phones don't find it.
    <svg viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label={`Code for ${text}`}>
      <path d={path} shapeRendering="crispEdges" />
    </svg>
  );
}

/** The codes to cut out and put on the tables. */
export default async function CodesPage() {
  const who = await requireStaff("menu");
  if (!isFirst()) redirect("/staff/today");
  const [{ tables }, url] = await Promise.all([readSettings(getDb()), siteUrl()]);
  return (
    <>
      <Bar who={who} here="/staff/orders" />
      <main>
        <Head title="Menu codes" about="Print this page, and cut out the cards.">
          <PrintButton label="Print" />
          <Link href="/staff/orders/setup" className="as-button plain">
            Back
          </Link>
        </Head>
        <div className="codes">
          <figure>
            <figcaption>Bayagima</figcaption>
            <Code text={`${url}/menu`} />
            <p>Our menu</p>
          </figure>
          {tables.map((t) => (
            <figure key={t.name}>
              <figcaption>Bayagima</figcaption>
              <Code text={`${url}/menu?table=${encodeURIComponent(t.name)}`} />
              <p>Our menu, table {t.name}</p>
            </figure>
          ))}
        </div>
      </main>
    </>
  );
}
