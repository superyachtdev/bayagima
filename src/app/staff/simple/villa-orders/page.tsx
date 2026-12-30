import type { Metadata } from "next";
import { requireStaff } from "../../session";
import { takeBackVillaOrder } from "../../stock-actions";
import { EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { ResultForm } from "@/components/staff/result-form";
import { VillaOrder } from "@/components/stock/villa-order";
import { getDb } from "@/db";
import { readMenu } from "@/lib/orders";
import { readOrderUse, readPortions } from "@/lib/stock";

export const metadata: Metadata = { title: "What guests ordered" };

const time = (at: Date) =>
  at.toLocaleString("en-GB", {
    timeZone: "Asia/Colombo",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

/** One screen for the villa, in place of the hotel's orders: staff add what guests had. */
export default async function VillaOrdersPage() {
  const who = await requireStaff("villa-stock");
  const db = getDb();
  const [menu, portions, latest] = await Promise.all([
    readMenu(db),
    readPortions(db, "villa"),
    readOrderUse(db, "villa"),
  ]);
  const groups = (["drinks", "food"] as const).map((kind) => ({
    name: W[kind],
    items: menu
      .filter((item) => item.kind === kind)
      .map(({ id, name, about }) => ({ id, name, about, left: portions.get(id) })),
  }));
  return (
    <EasyPage
      who={who}
      title={W.villaOrder}
      about={W.villaOrderHelp}
      back={who.simple ? "/staff/simple" : "/staff/stock/villa"}
    >
      <VillaOrder
        entry={crypto.randomUUID()}
        groups={groups.filter((group) => group.items.length > 0)}
      />
      <h2>{W.justAdded}</h2>
      {latest.length === 0 && <p>{W.nothingAdded}</p>}
      <ul className="list">
        {latest.slice(0, 20).map(({ order: o, item }) => (
          <li key={`${o.id}:${item.line}`}>
            <span className={item.status === "cancelled" ? "is-gone" : undefined}>
              <b>{item.count}</b> {item.name}
              <br />
              <small>{W.addedBy(time(o.at), o.who)}</small>
              {o.note && <small> “{o.note}”</small>}
            </span>
            {item.status === "cancelled" ? (
              <span>{W.isRemoved}</span>
            ) : (
              <ResultForm action={takeBackVillaOrder}>
                <input type="hidden" name="order" value={o.id} />
                <input type="hidden" name="line" value={item.line} />
                <button className="plain small">{W.removeIt}</button>
              </ResultForm>
            )}
          </li>
        ))}
      </ul>
    </EasyPage>
  );
}
