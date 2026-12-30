import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireStaff } from "../../../session";
import { EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { readSettings } from "@/lib/hotel-settings";
import { money } from "@/lib/rates";
import { both, rupees } from "@/lib/rupees";
import { readTabs } from "@/lib/running-tabs";

export const metadata: Metadata = { title: "Running tab" };

const when = (at: Date) =>
  at.toLocaleString("en-GB", {
    timeZone: "Asia/Colombo",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });

/** The food and drinks of one room so far. */
export default async function TabPage({ params }: PageProps<"/staff/simple/tabs/[id]">) {
  const who = await requireStaff("orders");
  const db = getDb();
  const { id } = await params;
  const { rupees: rate } = await readSettings(db);
  const tab = (await readTabs(db, rate)).find((t) => t.booking.id === id);
  if (!tab) redirect("/staff/simple/tabs");
  const { booking, room, lines, owedCents } = tab;
  const price = (x: { cents: number; lkr: number }) =>
    rate ? (
      <>
        {rupees(x.lkr)}
        <small>{money(x.cents, booking.currency)}</small>
      </>
    ) : (
      money(x.cents, booking.currency)
    );

  return (
    <EasyPage who={who} title={room.name} about={booking.name} back="/staff/simple/tabs">
      {lines.length === 0 ? (
        <p>{W.emptyTab}</p>
      ) : (
        <ul className="list card easy__order easy__bill">
          {lines.map((line) => (
            <li key={line.id}>
              <span>
                {line.what}
                <small>{when(line.at)}</small>
              </span>
              <span>{price(line)}</span>
            </li>
          ))}
          <li>
            <b>{W.tabTotal}</b>
            <b>{price(tab)}</b>
          </li>
        </ul>
      )}
      {lines.length > 0 && owedCents < tab.cents && (
        <p className="good">
          {owedCents > 0 ? W.partPaid(both(owedCents, booking.currency, rate)) : W.allPaid}
        </p>
      )}
      <div className="easy__turns">
        <Link href={`/staff/simple/order?room=${id}`} className="as-button">
          {W.orderMore}
        </Link>
        <Link href="/staff/simple" className="as-button plain">
          {W.home}
        </Link>
      </div>
    </EasyPage>
  );
}
