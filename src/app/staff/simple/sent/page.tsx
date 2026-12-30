import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cancelOrder } from "../../order-actions";
import { requireStaff } from "../../session";
import { Done, EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { formatTime } from "@/lib/dates";
import { readOrders } from "@/lib/orders";
import { readTable, titleOf } from "@/lib/tables";

export const metadata: Metadata = { title: "Order sent" };

export default async function SentPage({ searchParams }: PageProps<"/staff/simple/sent">) {
  const who = await requireStaff("orders");
  const { order: id } = await searchParams;
  const { open, done } = await readOrders(getDb());
  const found = [...open, ...done].find(({ order }) => order.id === id);
  if (!found) redirect("/staff/simple/orders");
  const { order, lines } = found;
  const table = await readTable(getDb(), order.bookingId);
  const left = lines.filter((l) => l.status !== "cancelled");
  return (
    <EasyPage who={who}>
      {left.length > 0 ? (
        <Done title={W.sent}>
          <p>
            {order.place || order.room}: {left.map((l) => `${l.count} ${l.name}`).join(", ")}
          </p>
          <p>{W.orderedAt(formatTime(order.at), order.who)}</p>
          <p>{W.sentHelp}</p>
        </Done>
      ) : (
        <h1>{W.notSentAnyMore}</h1>
      )}
      <div className="easy__turns">
        {table && (
          <Link href={`/staff/simple/tables/${table.id}`} className="as-button plain">
            {W.tableBill(titleOf(table))}
          </Link>
        )}
        <Link href="/staff/simple/order" className="as-button">
          {W.anotherOrder}
        </Link>
        <Link href="/staff/simple" className="as-button plain">
          {W.home}
        </Link>
        {left.some((l) => l.status === "new") && (
          <ResultForm action={cancelOrder}>
            <input type="hidden" name="order" value={order.id} />
            <button className="plain">{W.cancelOrder}</button>
          </ResultForm>
        )}
      </div>
    </EasyPage>
  );
}
