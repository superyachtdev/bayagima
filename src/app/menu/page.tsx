import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { GuestMenu } from "@/components/guest-menu";
import { getDb } from "@/db";
import { menuNow } from "@/lib/dish";
import { readSettings } from "@/lib/hotel-settings";
import { readMenu } from "@/lib/orders";
import logo from "@/photos/logo.png";
import "@/styles/menu.css";

export const metadata: Metadata = { title: "Menu", robots: { index: false } };

/** The hotel's menu on the phone of a guest, from the QR code on their table. */
export default async function GuestMenuPage({ searchParams }: PageProps<"/menu">) {
  // First, so that the build knows not to make this page ahead of time.
  const asked = (await searchParams).table;
  const db = getDb();
  const settings = await readSettings(db);
  if (settings.guestMenu === "off") notFound();
  const table = settings.tables.find((t) => t.name === asked)?.name;
  const menu = menuNow(await readMenu(db), settings);
  const kinds = { food: "Food", drinks: "Drinks" };
  const names = [...new Set(menu.map((item) => item.category || kinds[item.kind]))];
  return (
    <main className="dine">
      <header>
        <Image src={logo} alt="Bayagima" sizes="200px" className="dine__logo" loading="eager" />
        <h1>Menu</h1>
        {table && <p>Table {table}</p>}
      </header>
      <GuestMenu
        groups={names.map((name) => ({
          name,
          items: menu
            .filter((item) => (item.category || kinds[item.kind]) === name)
            .map(({ id, name, about, photo, lkr, was, soldOut, choices }) => ({
              id,
              name,
              about,
              photo: photo.replace("/staff/orders/photo/", "/menu/photo/"),
              lkr,
              was,
              soldOut,
              choices,
            })),
        }))}
        rate={settings.rupees}
        table={settings.guestMenu === "order" ? table : undefined}
      />
      <footer>
        <p>Prices include all taxes. Please tell us about any allergies.</p>
      </footer>
    </main>
  );
}
