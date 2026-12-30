import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireStaff } from "../../../session";
import { Big, EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { withPacks } from "@/lib/amounts";
import { isLow, readIngredients } from "@/lib/stock";

export const metadata: Metadata = { title: "Stock" };

/** The stock in simple mode: one button for each job, and what to buy. */
export default async function SimpleStockPage({ params }: PageProps<"/staff/simple/stock/[place]">) {
  const place = z.enum(["hotel", "villa"]).safeParse((await params).place);
  if (!place.success) notFound();
  const here = place.data;
  const who = await requireStaff(`${here}-stock`);
  const low = (await readIngredients(getDb(), here)).filter(isLow);
  const page = `/staff/simple/stock/${here}`;
  return (
    <EasyPage who={who} title={W.stockOf[here]} back="/staff/simple">
      <div className="bigs">
        {here === "villa" && (
          <>
            <Big href={`${page}/dishes`} icon="orders" name={W.jobs.dishes.name}>
              {W.jobs.dishes.button}
            </Big>
            <Big href={`${page}/used`} icon="stock" name={W.jobs.used.name}>
              {W.jobs.used.button}
            </Big>
          </>
        )}
        <Big href={`${page}/delivery`} icon="plus" name={W.jobs.delivery.name}>
          {W.jobs.delivery.button}
        </Big>
        <Big href={`${page}/waste`} icon="x" name={W.jobs.waste.name}>
          {W.jobs.waste.button}
        </Big>
        <Big href={`${page}/count`} icon="check" name={W.jobs.count.name}>
          {W.jobs.count.button}
        </Big>
      </div>
      <h2>{W.toBuy}</h2>
      {low.length === 0 ? (
        <p>{W.nothingToBuy}</p>
      ) : (
        <ul className="list easy__order">
          {low.map((i) => (
            <li key={i.id}>
              <b>{i.name}</b>
              <span>{i.stock < 0 ? W.countIt : W.stillHave(withPacks(i.stock, i))}</span>
            </li>
          ))}
        </ul>
      )}
      <Big href={`/staff/stock/${here}`} name={W.allStock} plain />
    </EasyPage>
  );
}
